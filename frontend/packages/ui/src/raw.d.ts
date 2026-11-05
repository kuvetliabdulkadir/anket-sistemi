// Vite'ın `?raw` içe aktarımı için tip (dosyayı ham metin olarak getirir).
declare module '*?raw' {
  const content: string;
  export default content;
}
