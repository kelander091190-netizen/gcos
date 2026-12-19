#!/usr/bin/env node
/**
 * 从 GCOS 品牌 SVG 生成真实 favicon.ico（32x32，ICO 容器嵌入 PNG）。
 * 只做静态资源生成，不涉及任何业务数据或能力宣称。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.resolve(process.argv[2] ?? '.');
const svgPath = path.join(ROOT, 'apps/web/public/gcos-logo.svg');
const icoOut = path.join(ROOT, 'apps/web/public/favicon.ico');
const svg = readFileSync(svgPath, 'utf8');

const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  const pngBase64 = await page.evaluate(async (svgText) => {
    const img = new Image();
    const src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgText)));
    img.src = src;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, 32, 32);
    return c.toDataURL('image/png').split(',')[1];
  }, svg);

  const png = Buffer.from(pngBase64, 'base64');
  // ICO: header(6) + 1 directory entry(16) + PNG payload
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // image count
  const entry = Buffer.alloc(16);
  entry.writeUInt8(32, 0); // width
  entry.writeUInt8(32, 1); // height
  entry.writeUInt8(0, 2);  // palette colors
  entry.writeUInt8(0, 3);  // reserved
  entry.writeUInt16LE(1, 4);  // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(png.length, 8); // image size
  entry.writeUInt32LE(22, 12); // image offset
  const ico = Buffer.concat([header, entry, png]);
  writeFileSync(icoOut, ico);
  process.stdout.write(`favicon.ico written: ${icoOut} (${ico.length} bytes, PNG payload ${png.length})\n`);
} finally {
  await browser.close();
}
