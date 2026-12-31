/**
 * Escala aplicada pelo CSS `zoom` do sistema (120% no padrão). Navegadores atuais medem a tela e o
 * ponteiro já ampliados, mas `top`, `left` e `width` são ampliados de novo: divida pela escala antes de usar.
 * Navegadores antigos, sem `currentCSSZoom`, medem sem a ampliação e não precisam de ajuste.
 */
export function appScaleOf(element: Element | null | undefined) {
  return (element as (Element & { currentCSSZoom?: number }) | null | undefined)?.currentCSSZoom || 1;
}
