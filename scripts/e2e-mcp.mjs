import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { PDFDocument } from 'pdf-lib';

const exe = path.resolve(process.env.VOLUMA_EXE || 'Voluma.exe');
const sample = path.resolve('assets/M0-阅读样本.pdf');
const formSample = path.resolve('assets/M3-表单样本.pdf');
const tmp = path.resolve('tmp-e2e');
fs.mkdirSync(tmp, { recursive: true });
for (const f of ['mcp-clean.pdf', 'mcp-extract.pdf', 'mcp-flat.pdf', 'mcp-plan.pdf', 'mcp-merge.pdf', 'mcp-crop.pdf']) {
  try { fs.rmSync(path.join(tmp, f), { force: true }); } catch {}
}
for (const f of fs.readdirSync(tmp)) {
  if (f.startsWith('mcp-split-')) fs.rmSync(path.join(tmp, f), { force: true });
}
fs.copyFileSync(sample, path.join(tmp, 'mcp-plan.pdf'));
fs.copyFileSync(sample, path.join(tmp, 'mcp-merge-part.pdf'));

const child = spawn(exe, ['--mcp'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
let nextId = 1;
const pending = new Map();
let stdoutBuf = '';
child.stdout.on('data', (buf) => {
  stdoutBuf += buf.toString('utf8');
  const lines = stdoutBuf.split(/\r?\n/);
  stdoutBuf = lines.pop() || '';
  for (const line of lines) {
    if (!line.startsWith('{')) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id != null && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    } catch (e) {
      console.error('bad stdout line', line, e);
    }
  }
});
child.stderr.on('data', (b) => process.stderr.write(b));
child.on('exit', (code) => {
  for (const { reject } of pending.values()) reject(new Error(`voluma-mcp exited ${code}`));
  pending.clear();
});

function call(method, params, timeout = 20000) {
  const id = nextId++;
  const req = { jsonrpc: '2.0', id, method, params };
  child.stdin.write(JSON.stringify(req) + '\n');
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`${method} timeout`));
      }
    }, timeout);
  });
}

function textOf(result) {
  const block = result?.content?.find((x) => x.type === 'text');
  if (!block) throw new Error('tool returned no text');
  if (result.isError) throw new Error(block.text);
  return JSON.parse(block.text);
}

const init = await call('initialize', {
  protocolVersion: '2024-11-05',
  capabilities: {},
  clientInfo: { name: 'voluma-e2e', version: '0.1' },
});
console.log('server', init.serverInfo.name, init.serverInfo.version, init.protocolVersion);
child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

const list = await call('tools/list', {});
const names = list.tools.map((t) => t.name);
console.log('tools', names.join(', '));
for (const need of [
  'voluma_pdf_info',
  'voluma_extract_pages',
  'voluma_export_clean',
  'voluma_apply_page_plan',
  'voluma_merge_pdfs',
  'voluma_split_pdf',
  'voluma_crop_pages',
  'voluma_crop_info',
  'voluma_flatten_form',
  'voluma_list_bookmarks',
  'voluma_add_bookmark',
  'voluma_export_bookmarks',
  'voluma_search_text',
  'voluma_page_rotation',
]) {
  if (!names.includes(need)) throw new Error(`missing tool ${need}`);
}
if (names.length !== 14) throw new Error(`expected 14 tools, got ${names.length}`);

const info = textOf(await call('tools/call', { name: 'voluma_pdf_info', arguments: { path: sample } }));
if (info.pages !== 5) throw new Error('sample should have 5 pages');
console.log('info', info.pages, 'pages', info.pageSizes[0].width + 'x' + info.pageSizes[0].height);

const extract = textOf(await call('tools/call', {
  name: 'voluma_extract_pages',
  arguments: { path: sample, dest: path.join(tmp, 'mcp-extract.pdf'), pages: '1-3' },
}));
const exDoc = await PDFDocument.load(fs.readFileSync(path.join(tmp, 'mcp-extract.pdf')));
if (exDoc.getPageCount() !== 3) throw new Error('extract should produce 3 pages');
console.log('extract', extract.pages, 'pages');

const clean = textOf(await call('tools/call', {
  name: 'voluma_export_clean',
  arguments: { path: sample, dest: path.join(tmp, 'mcp-clean.pdf') },
}));
const cleanInfo = textOf(await call('tools/call', { name: 'voluma_pdf_info', arguments: { path: path.join(tmp, 'mcp-clean.pdf') } }));
if (cleanInfo.annotations !== 0) throw new Error('clean pdf still has annotations');
console.log('clean', clean.bytes, 'bytes', clean.removed, 'removed');

const flat = textOf(await call('tools/call', {
  name: 'voluma_flatten_form',
  arguments: { path: formSample, dest: path.join(tmp, 'mcp-flat.pdf') },
}));
const flatDoc = await PDFDocument.load(fs.readFileSync(path.join(tmp, 'mcp-flat.pdf')));
if (flatDoc.getForm().getFields().length !== 0) throw new Error('form was not flattened');
console.log('flatten', flat.bytes, 'bytes, widgets 0');

const plan = textOf(await call('tools/call', {
  name: 'voluma_apply_page_plan',
  arguments: { path: path.join(tmp, 'mcp-plan.pdf'), order: [1, 2, 3, 4, 5], rotations: { '1': 90 }, backup: false },
}));
const planInfo = textOf(await call('tools/call', { name: 'voluma_pdf_info', arguments: { path: path.join(tmp, 'mcp-plan.pdf') } }));
if (planInfo.pageSizes[0].rotate !== 90) throw new Error('rotate 90 was not written');
console.log('plan', plan.pages, 'pages, page1 rotate', planInfo.pageSizes[0].rotate);

const merge = textOf(await call('tools/call', {
  name: 'voluma_merge_pdfs',
  arguments: {
    inputs: [sample, path.join(tmp, 'mcp-merge-part.pdf')],
    dest: path.join(tmp, 'mcp-merge.pdf'),
  },
}));
const mergeDoc = await PDFDocument.load(fs.readFileSync(path.join(tmp, 'mcp-merge.pdf')));
if (mergeDoc.getPageCount() !== 10) throw new Error('merge should produce 10 pages');
console.log('merge', merge.pages, 'pages');

const split = textOf(await call('tools/call', {
  name: 'voluma_split_pdf',
  arguments: {
    path: sample,
    mode: 'chunk',
    chunk: 2,
    destDir: tmp,
    prefix: 'mcp-split',
  },
}));
if (split.files.length !== 3) throw new Error('split should produce 3 files');
for (const [i, f] of split.files.entries()) {
  const d = await PDFDocument.load(fs.readFileSync(f.path));
  const expected = [2, 2, 1][i];
  if (d.getPageCount() !== expected) throw new Error(`split file ${i} pages ${d.getPageCount()}`);
}
console.log('split', split.files.length, 'files', split.files.map((f) => f.pages).join('/'));

const crop = textOf(await call('tools/call', {
  name: 'voluma_crop_pages',
  arguments: {
    path: sample,
    dest: path.join(tmp, 'mcp-crop.pdf'),
    pages: '1-3',
    margins: { top: 10, right: 20, bottom: 30, left: 40 },
  },
}));
const cropDoc = await PDFDocument.load(fs.readFileSync(path.join(tmp, 'mcp-crop.pdf')));
const mm = 72 / 25.4;
const box = cropDoc.getPage(0).getCropBox();
if (Math.abs(box.x - 40 * mm) > 0.1 || Math.abs(box.y - 30 * mm) > 0.1) {
  throw new Error(`crop box ${JSON.stringify(box)}`);
}
console.log('crop', crop.pages, 'pages', Math.round(box.width), 'x', Math.round(box.height), 'pt');

/* ---------- 1.4 只读裁边信息 voluma_crop_info ---------- */
const cropInfo = textOf(await call('tools/call', {
  name: 'voluma_crop_info',
  arguments: { path: path.join(tmp, 'mcp-crop.pdf'), page: 1 },
}));
const mm2 = 72 / 25.4;
if (!cropInfo.mediaBox) throw new Error('crop_info missing mediaBox');
if (Math.abs(cropInfo.mediaBox[2] - 612) > 0.1 || Math.abs(cropInfo.mediaBox[3] - 792) > 0.1) {
  throw new Error(`mediaBox changed: ${JSON.stringify(cropInfo.mediaBox)}`);
}
if (!cropInfo.cropped || !cropInfo.cropBox) throw new Error('crop page should report cropBox');
if (Math.abs(cropInfo.cropBox[0] - 40 * mm2) > 0.1 || Math.abs(cropInfo.cropBox[1] - 30 * mm2) > 0.1) {
  throw new Error(`cropBox mismatch: ${JSON.stringify(cropInfo.cropBox)}`);
}
console.log('crop_info media', cropInfo.mediaBox.join(','), 'crop', cropInfo.cropBox.join(','), 'rotation', cropInfo.rotation);

const cropInfoOrig = textOf(await call('tools/call', {
  name: 'voluma_crop_info',
  arguments: { path: sample, page: 1 },
}));
if (cropInfoOrig.cropped) throw new Error('original sample should not carry a CropBox');
console.log('crop_info original mediaBox preserved ok');

/* ---------- 1.3 书签：列出 / 添加 / 导出 ---------- */
const bmPdf = path.join(tmp, `mcp-bookmark-${process.pid}.pdf`);
fs.copyFileSync(sample, bmPdf);

const bmEmpty = textOf(await call('tools/call', { name: 'voluma_list_bookmarks', arguments: { path: bmPdf } }));
if (bmEmpty.count !== 0) throw new Error(`fresh bookmark store should be empty, got ${bmEmpty.count}`);
console.log('bookmarks empty list ok');

const bm1 = textOf(await call('tools/call', {
  name: 'voluma_add_bookmark',
  arguments: { path: bmPdf, page: 1, name: 'MCP 书签一', note: '备注一', scrollOffset: 40 },
}));
const bm2 = textOf(await call('tools/call', {
  name: 'voluma_add_bookmark',
  arguments: { path: bmPdf, page: 3, name: 'MCP 书签二', note: '', scrollOffset: 120 },
}));
if (!bm1.bookmark.id || !bm2.bookmark.id) throw new Error('added bookmarks missing id');

const bmList = textOf(await call('tools/call', { name: 'voluma_list_bookmarks', arguments: { path: bmPdf } }));
if (bmList.count !== 2) throw new Error(`expected 2 bookmarks, got ${bmList.count}`);
for (const b of bmList.bookmarks) {
  for (const f of ['id', 'page', 'name', 'note', 'createdAt', 'scrollOffset']) {
    if (!(f in b)) throw new Error(`bookmark missing field ${f}`);
  }
}
console.log('bookmarks list', bmList.count, 'records, fields ok');

const bmJson = path.join(tmp, 'mcp-bookmarks.json');
const bmCsv = path.join(tmp, 'mcp-bookmarks.csv');
const expJson = textOf(await call('tools/call', {
  name: 'voluma_export_bookmarks',
  arguments: { path: bmPdf, dest: bmJson, format: 'json' },
}));
const expCsv = textOf(await call('tools/call', {
  name: 'voluma_export_bookmarks',
  arguments: { path: bmPdf, dest: bmCsv, format: 'csv' },
}));
const jsonRows = JSON.parse(fs.readFileSync(bmJson, 'utf8'));
if (jsonRows.length !== 2) throw new Error(`json export rows ${jsonRows.length}`);
if (!jsonRows[0].name || typeof jsonRows[0].scrollOffset !== 'number') throw new Error('json export fields invalid');
const csvText = fs.readFileSync(bmCsv, 'utf8');
if (!csvText.startsWith('page,name,note,createdAt,scrollOffset\n')) throw new Error('csv header mismatch');
if (csvText.trim().split('\n').length !== 3) throw new Error('csv row count mismatch');
console.log('bookmarks export json', expJson.bytes, 'bytes; csv', expCsv.bytes, 'bytes');

const bmBad = await call('tools/call', {
  name: 'voluma_add_bookmark',
  arguments: { path: bmPdf, page: 0, name: '越界' },
});
if (!bmBad.isError) throw new Error('page 0 should be isError');
console.log('bookmark invalid page rejected ok');

/* ---------- 1.5 只读全文检索 / 页面旋转 ---------- */
const searchDoc = await PDFDocument.create();
const sp = searchDoc.addPage([612, 792]);
sp.drawText('Voluma search keyword apple banana cherry', { x: 72, y: 700, size: 14 });
const searchPdf = path.join(tmp, 'mcp-search.pdf');
fs.writeFileSync(searchPdf, await searchDoc.save());

const searchRes = textOf(await call('tools/call', {
  name: 'voluma_search_text',
  arguments: { path: searchPdf, query: 'apple' },
}));
if (searchRes.count < 1) throw new Error('search_text should hit apple');
if (searchRes.hits[0].page !== 1) throw new Error('search hit should be page 1');
if (!/apple/i.test(searchRes.hits[0].snippet)) throw new Error('snippet missing match');
console.log('search_text', searchRes.count, 'hits, page', searchRes.hits[0].page);

const rotRes = textOf(await call('tools/call', {
  name: 'voluma_page_rotation',
  arguments: { path: path.join(tmp, 'mcp-plan.pdf'), page: 1 },
}));
if (rotRes.rotation !== 90) throw new Error(`page_rotation expected 90, got ${rotRes.rotation}`);
console.log('page_rotation page1 =', rotRes.rotation);

const err = await call('tools/call', { name: 'voluma_pdf_info', arguments: { path: 'D:\\no-such-file.pdf' } });
if (!err.isError) throw new Error('missing file should be isError');
console.log('error path ok:', err.content[0].text);

child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'exit' }) + '\n');
child.stdin.end();
await new Promise((r) => child.on('exit', r));
console.log('MCP OK');
