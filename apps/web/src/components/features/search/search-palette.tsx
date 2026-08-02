"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";

/** Cmd/Ctrl+K command palette with a 250ms debounce. Vietnamese accent-folding
 *  and typo tolerance are handled server-side (unaccent + pg_trgm). */
export function SearchPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState("");
  const [debounced, setDebounced] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 0);
    else {
      setRaw("");
      setDebounced("");
      setActive(0);
    }
  }, [open]);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(raw), 250);
    return () => clearTimeout(timer);
  }, [raw]);

  const { data } = useQuery({
    queryKey: ["search", debounced],
    queryFn: () => api.search(debounced),
    enabled: debounced.trim().length >= 2
  });

  const results = data?.items ?? [];

  function go(slug: string) {
    setOpen(false);
    router.push(`/products/${slug}`);
  }

  if (!open) {
    return (
      <button type="button" className="search-trigger" onClick={() => setOpen(true)} aria-label="Tìm kiếm">
        <span>Tìm cà phê</span>
        <kbd>⌘K</kbd>
      </button>
    );
  }

  return (
    <div className="search-backdrop" role="presentation" onClick={() => setOpen(false)}>
      <div
        className="search-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Tìm kiếm sản phẩm"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          className="search-input"
          value={raw}
          placeholder="Tìm theo tên, vùng trồng, hương vị..."
          onChange={(e) => {
            setRaw(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, results.length - 1));
            if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
            if (e.key === "Enter" && results[active]) go(results[active].slug);
          }}
        />
        <div className="search-results">
          {debounced.trim().length < 2 ? (
            <p className="muted search-hint">Nhập ít nhất 2 ký tự.</p>
          ) : results.length === 0 ? (
            <p className="muted search-hint">Không tìm thấy sản phẩm.</p>
          ) : (
            results.map((item, i) => (
              <button
                key={item.id}
                type="button"
                className={`search-result ${i === active ? "active" : ""}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => go(item.slug)}
              >
                {item.imageUrl ? (
                  <Image src={item.imageUrl} alt="" width={40} height={40} sizes="40px" />
                ) : (
                  <div className="image-fallback" />
                )}
                <div className="search-result-main">
                  <strong>{item.name}</strong>
                  {item.origin ? <span className="muted">{item.origin}</span> : null}
                </div>
                <span>{formatVnd(item.priceFromVnd)}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
