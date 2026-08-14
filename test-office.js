const fs=require("fs"),path=require("path"),os=require("os"),{execFileSync}=require("child_process");
const office=require("./electron/office");
let pass=0,fail=0;
const check=(n,c,x="")=>c?(console.log("  PASS  "+n),pass++):(console.log("  FAIL  "+n+" "+x),fail++);

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"office-"));
const build=(name,files)=>{
  const dir=path.join(tmp,name); 
  for(const [f,c] of Object.entries(files)){
    const p=path.join(dir,f); fs.mkdirSync(path.dirname(p),{recursive:true}); fs.writeFileSync(p,c);
  }
  const out=path.join(tmp,name+".zip");
  execFileSync("zip",["-qr",out,"."],{cwd:dir});
  return fs.readFileSync(out);
};

console.log("\n1) ZIP reader");
const simple=build("z",{ "a.txt":"hello", "nested/b.txt":"world" });
const entries=office.readZip(simple);
check("reads entries", entries["a.txt"].toString()==="hello" && entries["nested/b.txt"].toString()==="world");
check("rejects non-zip input", (()=>{try{office.readZip(Buffer.from("not a zip"));return false}catch{return true}})());

console.log("\n2) Column references");
check("A -> 0", office.colIndex("A1")===0);
check("B -> 1", office.colIndex("B7")===1);
check("Z -> 25", office.colIndex("Z2")===25);
check("AA -> 26", office.colIndex("AA1")===26);
check("BC -> 54", office.colIndex("BC12")===54);

console.log("\n3) XML entities");
check("ampersand", office.decode("A &amp; B")==="A & B");
check("angle brackets", office.decode("&lt;tag&gt;")==="<tag>");
check("numeric entity", office.decode("caf&#233;")==="café");
check("hex entity", office.decode("&#x2014;")==="—");

console.log("\n4) Spreadsheet");
const xlsx=build("book",{
 "xl/sharedStrings.xml":'<sst><si><t>Region</t></si><si><t>Revenue</t></si><si><t>North &amp; East</t></si><si><r><t>South</t></r><r><t>-West</t></r></si></sst>',
 "xl/workbook.xml":'<workbook><sheets><sheet name="Q3 Sales" sheetId="1"/><sheet name="Notes" sheetId="2"/></sheets></workbook>',
 "xl/worksheets/sheet1.xml":'<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>1248.75</v></c></row><row r="3"><c r="A3" t="s"><v>3</v></c><c r="C3"><v>99</v></c></row></sheetData></worksheet>',
 "xl/worksheets/sheet2.xml":'<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Inline, with comma</t></is></c></row></sheetData></worksheet>',
});
const sheet=office.extract(xlsx,"xlsx");
check("extracts successfully", sheet.ok && sheet.kind==="spreadsheet");
check("uses real sheet names", sheet.text.includes("Sheet: Q3 Sales") && sheet.text.includes("Sheet: Notes"));
check("resolves shared strings", sheet.text.includes("Region,Revenue"));
check("joins rich-text runs", sheet.text.includes("South-West"), "split runs must become one string");
check("decodes entities", sheet.text.includes("North & East"));
check("keeps numbers", sheet.text.includes("1248.75"));
check("aligns sparse cells", /South-West,,99/.test(sheet.text), "empty B3 must hold C3 in place");
check("escapes commas in CSV", sheet.text.includes('"Inline, with comma"'));
check("reports dimensions", /3 rows × 3 columns/.test(sheet.text));

console.log("\n5) Document");
const docx=build("doc",{
 "word/document.xml":'<w:document><w:body>'+
  '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Title Here</w:t></w:r></w:p>'+
  '<w:p><w:r><w:t>Plain </w:t></w:r><w:r><w:t>paragraph.</w:t></w:r></w:p>'+
  '<w:p><w:pPr><w:pStyle w:val="ListParagraph"/></w:pPr><w:r><w:t>A bullet</w:t></w:r></w:p>'+
  '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>H1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>H2</w:t></w:r></w:p></w:tc></w:tr>'+
  '<w:tr><w:tc><w:p><w:r><w:t>v1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>v2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'+
  '</w:body></w:document>',
});
const doc=office.extract(docx,"docx");
check("extracts successfully", doc.ok && doc.kind==="document");
check("headings become markdown", doc.text.includes("# Title Here"));
check("joins split runs", doc.text.includes("Plain paragraph."), "Word splits text across runs");
check("list items become bullets", doc.text.includes("- A bullet"));
check("tables become markdown", doc.text.includes("| H1 | H2 |") && doc.text.includes("| v1 | v2 |"));

console.log("\n6) Presentation");
const pptx=build("deck",{
 "ppt/slides/slide1.xml":'<p:sld><a:p><a:r><a:t>First slide</a:t></a:r></a:p><a:p><a:r><a:t>Second line</a:t></a:r></a:p></p:sld>',
 "ppt/slides/slide2.xml":'<p:sld><a:p><a:r><a:t>Slide two</a:t></a:r></a:p></p:sld>',
 "ppt/notesSlides/notesSlide1.xml":'<p:notes><a:p><a:r><a:t>Remember the numbers</a:t></a:r></a:p></p:notes>',
});
const ppt=office.extract(pptx,"pptx");
check("extracts successfully", ppt.ok && ppt.kind==="presentation");
check("numbers slides", ppt.text.includes("## Slide 1") && ppt.text.includes("## Slide 2"));
check("keeps slide order", ppt.text.indexOf("## Slide 1")<ppt.text.indexOf("## Slide 2"));
check("captures every text run", ppt.text.includes("First slide") && ppt.text.includes("Second line"));
check("includes speaker notes", ppt.text.includes("Remember the numbers"));

console.log("\n7) Failure modes");
check("legacy .xls explained, not crashed", (()=>{const r=office.extract(Buffer.from("\xD0\xCF\x11\xE0binary"),"xls");return !r.ok&&/re-save/i.test(r.error);})());
check("unknown extension refused", office.extract(simple,"rtf").ok===false);
check("supported list is complete", ["xlsx","docx","pptx"].every(e=>office.SUPPORTED.includes(e)));
check("corrupt archive reports cleanly", (()=>{const r=office.extract(Buffer.alloc(40),"xlsx");return r.ok===false&&Boolean(r.error);})());

console.log(`\n${fail===0?"ALL GREEN":"FAILURES"} — ${pass} passed, ${fail} failed\n`);
fs.rmSync(tmp,{recursive:true,force:true});
process.exit(fail?1:0);
