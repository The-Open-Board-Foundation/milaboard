declare module '*?url' {
  const url: string;
  export default url;
}
declare module 'fast-formula-parser';

declare module 'pdfmake/src/browser-extensions/index.js' {
  const pdfMake: typeof import('pdfmake/build/pdfmake.js');
  export default pdfMake;
}
