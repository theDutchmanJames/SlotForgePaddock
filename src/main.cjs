require('./typescript-dev.cjs'); // Development: load converted .cts files (see that file).
// Electron starts here (package.json main). The main process itself is main-process.cts; this file
// stays JavaScript because it must load the type hook before any TypeScript file.
require('./main-process.cjs');
