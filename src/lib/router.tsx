import React, { useEffect, useState } from 'react';

function readHash(): string {
  const raw = window.location.hash;
  if (!raw || raw === '#') return '/';
  return raw.startsWith('#') ? raw.slice(1) : raw;
}

export function navigate(to: string, opts?: { replace?: boolean }) {
  const normalized = to.startsWith('/') ? to : `/${to}`;
  const target = `#${normalized}`;
  if (opts?.replace) {
    window.history.replaceState(null, '', target);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else if (window.location.hash !== target) {
    window.location.hash = target;
  } else {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
}

export function useHashLocation(): { full: string; path: string; search: URLSearchParams } {
  const [full, setFull] = useState<string>(() => readHash());

  useEffect(() => {
    const onChange = () => setFull(readHash());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const qIdx = full.indexOf('?');
  const path = qIdx === -1 ? full : full.slice(0, qIdx) || '/';
  const search = new URLSearchParams(qIdx === -1 ? '' : full.slice(qIdx + 1));
  return { full, path, search };
}

export function matchRoute(pattern: string, path: string): Record<string, string> | null {
  const pParts = pattern.split('/').filter(Boolean);
  const aParts = path.split('/').filter(Boolean);
  if (pParts.length !== aParts.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < pParts.length; i++) {
    const pp = pParts[i];
    const ap = aParts[i];
    if (pp.startsWith(':')) {
      params[pp.slice(1)] = decodeURIComponent(ap);
    } else if (pp !== ap) {
      return null;
    }
  }
  return params;
}

interface LinkProps extends Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  href: string;
}

export function Link({ href, onClick, ...rest }: LinkProps) {
  const hashHref = href.startsWith('#') ? href : `#${href.startsWith('/') ? href : `/${href}`}`;
  return (
    <a
      href={hashHref}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
          return;
        }
        e.preventDefault();
        navigate(href);
      }}
      {...rest}
    />
  );
}
