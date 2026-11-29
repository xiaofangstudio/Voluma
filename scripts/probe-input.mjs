import puppeteer from "puppeteer-core";
const browser=await puppeteer.launch({executablePath:"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",headless:"new",args:["--no-sandbox"]});
const page=await browser.newPage(); page.on("pageerror",e=>console.log("ERR",e.message));
await page.goto("http://localhost:1424/",{waitUntil:"networkidle2"});
const set=await page.evaluate(async()=>{
  const res=await fetch('/ribbon-sample.pdf'); const blob=await res.blob();
  const file=new File([blob],'sample.pdf',{type:'application/pdf'});
  const dt=new DataTransfer(); dt.items.add(file);
  const input=document.querySelector('input[type=file]'); input.files=dt.files; input.dispatchEvent(new Event('change',{bubbles:true}));
  return res.status+"/"+input.files.length;
});
console.log("set",set);
await new Promise(r=>setTimeout(r,3000));
console.log("viewer",await page.evaluate(()=>!!document.querySelector('.ribbon-header')), "canvas",await page.evaluate(()=>document.querySelectorAll('.page-wrap canvas').length));
await browser.close();
