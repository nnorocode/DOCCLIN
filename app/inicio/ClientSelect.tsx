"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { appScaleOf } from "../../lib/app-scale";
export function ClientSelect({ label, value, onChange, options, showDot = false, compact = false, hideLabel = false, labelTrigger = false }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
  showDot?: boolean;
  compact?: boolean;
  hideLabel?: boolean;
  labelTrigger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const menuRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = menuRef.current, trigger = triggerRef.current;
    if (!open || !menu || !trigger) return;
    // A camada superior mantém a lista fora do recorte dos cards e diálogos.
    menu.showPopover?.();
    const viewport = window.visualViewport;
    const position = () => {
      const scale = appScaleOf(menu), box = trigger.getBoundingClientRect();
      const rect = { left: box.left / scale, top: box.top / scale, bottom: box.bottom / scale, width: box.width / scale };
      const top = (viewport?.offsetTop ?? 0) / scale, left = (viewport?.offsetLeft ?? 0) / scale;
      const width = (viewport?.width ?? window.innerWidth) / scale;
      const height = (viewport?.height ?? window.innerHeight) / scale;
      const below = top + height - rect.bottom - 16, above = rect.top - top - 16;
      const size = Math.min(rect.width, width - 16);
      Object.assign(menu.style, {
        position:"fixed", margin:"0", inset:"auto", boxSizing:"border-box",
        left:Math.max(left + 8, Math.min(rect.left, left + width - size - 8)) + "px",
        width:size + "px", minWidth:"0", overflowY:"auto", overscrollBehavior:"contain",
        touchAction:"pan-y", gridAutoRows:"max-content", zIndex:"10000"
      });
      const up = below < Math.min(280, menu.scrollHeight + 2) && above > below;
      menu.style.maxHeight = Math.max(0, Math.min(280, up ? above : below)) + "px";
      menu.style.top = (up ? rect.top - menu.offsetHeight - 8 : rect.bottom + 8) + "px";
    };
    position();
    const scroll = (event:Event) => { if(event.target !== menu) position(); };
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", position);
    viewport?.addEventListener("resize", position);
    viewport?.addEventListener("scroll", position);
    return () => {
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", position);
      viewport?.removeEventListener("resize", position);
      viewport?.removeEventListener("scroll", position);
      if (menu.isConnected) menu.hidePopover?.();
    };
  }, [open, options.length]);

  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (labelTrigger && open && rootRef.current?.contains(document.activeElement)) triggerRef.current?.focus();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [labelTrigger, open]);

  const statusDotClass = (option: string) => {
    const normalized = option.toLocaleLowerCase("pt-BR");
    if (/ativo|aprovad|paga|pago|recebid|resolvid|conclu|convertid|normal|enviad|em dia/.test(normalized) && !normalized.includes("inativo")) return "green";
    if (/inativo|cancelad|rejeitad|crítico|critico|atrasad|sem estoque|urgente|vencid/.test(normalized)) return "rose";
    if (/pendente|aguardando|em atendimento|andamento|agendad|atenção|atencao|proposta/.test(normalized)) return "amber";
    if (/novo|aberto|execução|execucao/.test(normalized)) return "blue";
    return "gray";
  };
  const dotClass = statusDotClass(value);

  return (
    <div className={compact ? "client-select compact" : "client-select"} ref={rootRef}>
      {hideLabel ? null : <label>{label}</label>}
      <div className="lab-select">
        <button ref={triggerRef} type="button" className="lab-select-trigger" aria-label={labelTrigger ? `${label}: ${value}` : undefined} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
          {showDot ? <i className={`client-select-dot ${dotClass}`} /> : null}
          <span>{value}</span>
          <ChevronDown size={16} className={open ? "open" : ""} />
        </button>
        {open ? (
          <div ref={menuRef} popover="manual" className="lab-select-menu" role="listbox" aria-label={label} onWheel={(event) => event.stopPropagation()} onTouchMove={(event) => event.stopPropagation()}>
            {options.map((option) => (
              <button type="button" role="option" aria-selected={value === option} key={option} onClick={() => {
                onChange(option);
                setOpen(false);
                if (labelTrigger) triggerRef.current?.focus();
              }}>
                {showDot ? <i className={`client-select-dot ${statusDotClass(option)}`} /> : null}
                <span>{option}</span>
                {value === option ? <Check size={15} /> : null}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
