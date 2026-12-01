// The types of the shared car library's thumbnail client (thumbnail-client.cjs), shipped beside it since library 1.1.0 and
// listed in MANIFEST.json. index.cjs uses it for Handle.thumbnail; a host app may also use it directly. The source
// thumbnail-client.cts is typed with these. A thumbnail's data stays `unknown`/`any`: it is the library's untrusted wire data.

declare namespace thumbnailClient {
  /** asks the library's worker (the handle's invoke: a method name and its input) */
  type Invoke = (method: string, input?: unknown) => Promise<any>; // any: wire data
  /** makes a thumbnail of a picture (runs in the host app's own worker, never in the library's) */
  type Encoder = (source: unknown) => unknown;
  /** the client's options */
  interface Options {
    /** how long one encoding may take, in milliseconds (default 20000) */
    timeout?: number;
  }
  /** the thumbnail client */
  interface Client {
    /** the thumbnail for this input ({ carId } and the like), made and stored first when the library has none */
    get(input: unknown): Promise<any>; // any: wire data
    /** starts making a car's thumbnail in the background, when an encoder is there and the queue is short */
    warm(carId: string): void;
    /** stops: waiting and running encodings are cancelled; settles when the queue is empty (its value means nothing) */
    close(): Promise<unknown>;
  }
}
/** a thumbnail client for one library handle */
declare function thumbnailClient(
  invoke: thumbnailClient.Invoke,
  encode?: thumbnailClient.Encoder,
  options?: thumbnailClient.Options
): thumbnailClient.Client;
export = thumbnailClient;
