// Interface scripts that also run as CommonJS modules under Node (tests) call require there:
// `typeof module === 'object' && module.exports ? require('./x.js') : root.X`. Only the interface projects
// include this; the Node projects have the real declaration.
/** The scripts that may be required, by id: the renderer project lists them (types/any-renderer.d.ts). */
interface RendererModules {}
declare function require<K extends keyof RendererModules>(id: K): RendererModules[K];
