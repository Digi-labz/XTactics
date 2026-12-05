// Copies the browser builds of the two bundled libraries into www/vendor (no CDN at runtime).
// Run after updating them:  npm run vendor
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const files = [
  ['node_modules/@supabase/supabase-js/dist/umd/supabase.js', 'www/vendor/supabase.js'],
  ['node_modules/qrcode-generator/dist/qrcode.js', 'www/vendor/qrcode.js']
];
for (const [from, to] of files) {
  fs.copyFileSync(path.join(root, from), path.join(root, to));
  console.log('copied', from, '->', to);
}
