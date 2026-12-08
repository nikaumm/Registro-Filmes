// Aplica o tema salvo antes de a página aparecer, para não piscar o tema errado.
// Fica num arquivo separado porque a política de segurança (CSP) bloqueia scripts embutidos no HTML.
document.documentElement.dataset.tema =
  localStorage.getItem("tema") ||
  (matchMedia("(prefers-color-scheme: dark)").matches ? "escuro" : "claro");
