/**
 * Dados da empresa usados nas páginas legais e no rodapé.
 * Preencha legalName, taxId, address e dataOfficer somente com os dados oficiais; vazio não aparece no site.
 */
export const company = {
  name: "Noro Code",
  product: "DOCCLIN",
  site: "https://docclin.nnorocode.com",
  email: "contact@nnorocode.com",
  legalName: "",
  taxId: "",
  address: "",
  dataOfficer: "",
};
/** Data da versão em vigor dos Termos e da Política. Mudou o texto de forma relevante? Mude a data. */
export const legalVersion = "2026-12-31";
export const legalDate = legalVersion.split("-").reverse().join("/");
