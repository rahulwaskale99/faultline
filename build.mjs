import fs from 'node:fs';
import { build } from 'esbuild';
const read = (file) => fs.readFileSync(file, 'utf8');
const font = (name) =>
  fs
    .readFileSync('node_modules/@fontsource-variable/' + name + '/files/' + name + '-latin-wght-normal.woff2')
    .toString('base64');
async function compile() {
  const js = await build({
    entryPoints: ['src/app.mjs'],
    format: 'iife',
    target: 'es2021',
    bundle: true,
    write: false,
    legalComments: 'none',
    minify: true,
  });
  const css = read('src/style.css')
    .replace('__INTER__', font('inter'))
    .replace('__JET__', font('jetbrains-mono'));
  const licenses = ['lucide', '@fontsource-variable/inter', '@fontsource-variable/jetbrains-mono']
    .map((n) => n + '\n' + read('node_modules/' + n + '/LICENSE'))
    .join('\n\n');
  const html = read('src/page.html')
    .replace('/*CSS*/', () => css)
    .replace(
      '<!--APP-->',
      () =>
        '<script>\n/*! ' +
        licenses.replaceAll('*/', '* /') +
        ' */\n' +
        js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') +
        '\n</script>',
    );
  fs.writeFileSync('index.html', html.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, ''));
  console.log('Built index.html (' + Math.round(Buffer.byteLength(html) / 1024) + ' KiB)');
}
await compile();
if (process.argv.includes('--watch')) {
  let t;
  fs.watch('src', () => {
    clearTimeout(t);
    t = setTimeout(() => compile().catch(console.error), 125);
  });
}
