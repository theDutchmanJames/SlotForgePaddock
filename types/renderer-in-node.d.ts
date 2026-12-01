// For the Node-side projects (tests, scripts) only. They check an interface script on its own when a test
// loads it, without the other interface scripts that define these shared names.
declare function toast(message: string, error?: boolean): void;
