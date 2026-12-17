import type { ReactNode } from "react";

export function Logo() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      {/* a net under a falling line: the backstop */}
      <path d="M2 4h16v3H2z" fill="#7C8CFF" />
      <path d="M4 9h12l-2 9H6L4 9Zm3 2 .9 5h1.4L9 11H7Zm4 0-.3 5h1.4l.9-5H11Z" fill="#FAFAFA" />
    </svg>
  );
}

export function Card({
  title,
  meta,
  children,
  bodyless,
  id,
}: {
  title: string;
  meta?: ReactNode;
  children: ReactNode;
  bodyless?: boolean;
  id?: string;
}) {
  return (
    <section className="card" id={id}>
      <div className="ch">
        <h3>{title}</h3>
        {meta !== undefined && <span className="sm">{meta}</span>}
      </div>
      {bodyless ? children : <div className="cb">{children}</div>}
    </section>
  );
}

export function Kpi(props: {
  label: string;
  value: string;
  accent?: boolean;
  sub?: ReactNode;
  exact?: string;
}) {
  return (
    <div className="kpi" title={props.exact}>
      <dt>{props.label}</dt>
      <dd className={props.accent ? "accent" : ""}>{props.value}</dd>
      {props.sub && <div className="dl">{props.sub}</div>}
    </div>
  );
}

export function KV({ k, v, tone }: { k: string; v: ReactNode; tone?: "ok" | "wn" | "dg" | "ac" }) {
  return (
    <div className="kv">
      <span>{k}</span>
      <span className={tone}>{v}</span>
    </div>
  );
}
