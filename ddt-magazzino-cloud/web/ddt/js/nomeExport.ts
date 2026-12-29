// "><(((º> sabusabu <º)))><"
/**
 * nomeExport.ts — Nome dell'Excel di un DDT, letto dalla risposta del server.
 *
 * Il nome lo decide /claude-to-excel (server/servizi/nomiExport.ts): mai oltre 10 caratteri più
 * ".xlsx", e lo manda nell'intestazione X-Export-Name (codificata con encodeURIComponent). La pagina
 * non lo calcola più da sola: con più PDF insieme il "fileName" di Claude supera i 1.000 caratteri e il
 * browser non salva un file con un nome così. Lo usano app.tsx («Conferma e scarica», «File recenti»)
 * e components/ArchivioTab.tsx («⬇ Excel»).
 */
export function nomeExcelDalServer(res: Response): string {
  try {
    return decodeURIComponent(res.headers.get('X-Export-Name') || '') || 'DDT.xlsx';
  } catch {
    // intestazione rotta: un nome qualsiasi, purché corto (il file è comunque quello giusto)
    return 'DDT.xlsx';
  }
}
