const fs = require('node:fs');
fs.mkdirSync('.test-dist', { recursive: true });
fs.writeFileSync('.test-dist/package.json', JSON.stringify({ type: 'commonjs' }));
