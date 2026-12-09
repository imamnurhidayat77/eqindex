'use client';
// The EQ365 cart lives in localStorage (guest checkout, no account needed).
// Every open tab and the shop bar stay in sync through one window event.
import { useCallback, useEffect, useState } from 'react';
import { CART_KEY, addToCart, parseCart, setQty } from '../../lib/eq365.mjs';

const EVENT = 'eq365-cart';

function read() {
  try { return parseCart(window.localStorage.getItem(CART_KEY)); } catch { return []; }
}

function write(cart) {
  try { window.localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch { /* private mode: cart lasts this page only */ }
  window.dispatchEvent(new Event(EVENT));
}

export function useCart() {
  const [cart, setCart] = useState([]);
  useEffect(() => {
    const sync = () => setCart(read());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  const add = useCallback((id, qty = 1) => write(addToCart(read(), id, qty)), []);
  const change = useCallback((id, qty) => write(setQty(read(), id, qty)), []);
  const clear = useCallback(() => write([]), []);
  return { cart, add, change, clear };
}
