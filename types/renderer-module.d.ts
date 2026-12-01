// For the interface scripts only (the renderer and Portal projects): `module` is defined only when the
// tests load an interface file in Node, and the scripts check `typeof module === 'object'` first.
// Node code (the main process, tests and scripts) has Node's own `module` from @types/node.
declare var module: { exports: unknown } | undefined;
