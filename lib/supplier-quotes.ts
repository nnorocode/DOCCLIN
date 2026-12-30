export type PurchaseQuote = { id:string; name:string; supplier:string; supplierId?:string; price:number; date:string };

const normalize = (name:string) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");

export function matchingSuppliers(rows:string[][], name:string) {
  return rows.filter(row => row[1] && normalize(row[1]) === normalize(name));
}

export function supplierHistory(quotes:PurchaseQuote[], suppliers:string[][], record:string[]) {
  const unique = matchingSuppliers(suppliers,record[1]).length === 1;
  return quotes.filter(quote => quote.supplierId ? quote.supplierId === record[0]
    : unique && normalize(quote.supplier) === normalize(record[1]))
    .sort((a,b) => b.date.localeCompare(a.date));
}
