// Interface scripts that also run as CommonJS modules under Node (tests) call require there:
// `typeof module === 'object' && module.exports ? require('./x.js') : root.X`. Only the interface projects
// include this; the Node projects have the real declaration.
declare function require(id: string): any;
