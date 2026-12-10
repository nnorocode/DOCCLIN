'use client';
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { appStorage, isRemoteStorage } from './local-store';

export function usePersistentState<T>(key: string, initial: T | (() => T), remoteInitial?: T): [T, Dispatch<SetStateAction<T>>] {
  const read = useCallback(() => {
    const stored = appStorage.getItem(key);
    if (stored !== null) { try { return JSON.parse(stored) as T; } catch { throw new Error('Dados salvos inválidos.'); } }
    if (isRemoteStorage() && remoteInitial !== undefined) return remoteInitial;
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  }, [key]); // Defaults are used only on mount or when the key changes.
  const [state, setState] = useState<T>(read);
  const current = useRef(state);
  const activeKey = useRef(key);
  const setPersistent = useCallback<Dispatch<SetStateAction<T>>>((action) => {
    const next = typeof action === 'function' ? (action as (value: T) => T)(current.current) : action;
    appStorage.setItem(key, JSON.stringify(next));
    current.current = next;
    setState(next);
  }, [key]);
  useEffect(() => { if (activeKey.current !== key) { activeKey.current = key; current.current = read(); setState(current.current); } }, [key, read]);
  useEffect(() => { const refresh=()=>{current.current=read();setState(current.current);}; window.addEventListener('gest-data-refreshed',refresh);window.addEventListener('gest-data-changed',refresh);return()=>{window.removeEventListener('gest-data-refreshed',refresh);window.removeEventListener('gest-data-changed',refresh);}; },[read]);
  return [state, setPersistent];
}
