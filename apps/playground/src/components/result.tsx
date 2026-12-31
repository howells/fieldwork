"use client";

// The finished run: the cited answer, the product's variants, the values
// pulled off a page, and a box for the next question.
import Image from "next/image";
import { useState } from "react";

import type { Answer, Piece } from "@/lib/answer";
import type { Detail, Field } from "@/lib/findings";
import {
  NOT_FOUND,
  deliveryOf,
  detailsOf,
  factsOf,
  fieldLabel,
  optionName,
  variantName,
} from "@/lib/findings";
import { domainOf, priceText } from "@/lib/format";
import { keyed } from "@/lib/keyed";
import type { ProductOutput, Variant } from "@/lib/outputs";
import { PROVIDER_LABELS, isProviderId } from "@/lib/providers";

const providerLabel = (id: string): string =>
  isProviderId(id) ? PROVIDER_LABELS[id] : id;

const Cite = ({ number, url }: { number: number; url: string }) => (
  <a
    className="figures text-map-blue type-micro hover:text-ink px-px align-super transition-colors duration-150"
    href={url}
    rel="noreferrer"
    target="_blank"
    title={domainOf(url)}
  >
    {number}
  </a>
);

/** A citation follows its word after a space, unless it opens a bracket or follows one. */
const spaceBefore = (pieces: readonly Piece[], index: number): string => {
  const before = pieces[index - 1];

  return before?.kind === "text" && /[\s(]$/u.test(before.text) ? "" : " ";
};

const Paragraph = ({
  clamped = false,
  pieces,
}: {
  clamped?: boolean;
  pieces: readonly Piece[];
}) => (
  <p className={`type-body max-w-[76ch] ${clamped ? "line-clamp-4" : ""}`}>
    {keyed(pieces, JSON.stringify).map(({ item: piece, key }, index) =>
      piece.kind === "text" ? (
        <span key={key}>{piece.text}</span>
      ) : (
        <span key={key}>
          {spaceBefore(pieces, index)}
          <Cite number={piece.number} url={piece.url} />
        </span>
      )
    )}
  </p>
);

/** Past this many words the answer opens folded to its first lines. */
const LONG_ANSWER = 140;

const wordsIn = (paragraphs: readonly (readonly Piece[])[]): number =>
  paragraphs
    .flat()
    .map((piece) => (piece.kind === "text" ? piece.text : ""))
    .join(" ")
    .split(/\s+/u)
    .filter((word) => word !== "").length;

export const AnswerBlock = ({ answer }: { answer: Answer }) => {
  const long = wordsIn(answer.paragraphs) > LONG_ANSWER;
  const [open, setOpen] = useState(false);
  const folded = long && !open;
  const shown = folded ? answer.paragraphs.slice(0, 1) : answer.paragraphs;

  return (
    <div className="animate-rise flex flex-col gap-2">
      {answer.headline === undefined ? null : (
        <h2 className="type-title max-w-[60ch] text-pretty">
          {answer.headline}
        </h2>
      )}
      {keyed(shown, JSON.stringify).map(({ item, key }) => (
        <Paragraph clamped={folded} key={key} pieces={item} />
      ))}
      {long ? (
        <button
          aria-expanded={open}
          className="hit-area text-graphite type-label strong hover:text-ink self-start transition-colors duration-150"
          onClick={() => {
            setOpen(!open);
          }}
          type="button"
        >
          {open ? "Show less" : "Show all"}
        </button>
      ) : null}
    </div>
  );
};

const SHOWN = 6;

interface Columns {
  delivery: boolean;
  price: boolean;
  sku: boolean;
}

const VariantRow = ({
  columns,
  index,
  variant,
}: {
  columns: Columns;
  index: number;
  variant: Variant;
}) => {
  const [image] = variant.images ?? [];
  const price = priceText(variant.price);
  const was = priceText(variant.originalPrice);

  const details = detailsOf(variant)
    .map((detail) => `${detail.label} ${detail.value}`)
    .join(" · ");

  return (
    <tr className="border-rule h-9 border-b">
      <td className="p-0">
        {image === undefined ? (
          <span
            aria-hidden
            className="rounded-swatch bg-wash block aspect-[4/3] w-8"
          />
        ) : (
          <Image
            alt=""
            className="rounded-swatch bg-wash block aspect-[4/3] h-auto w-8 object-cover"
            height={24}
            loading="lazy"
            referrerPolicy="no-referrer"
            src={image.url}
            unoptimized
            width={32}
          />
        )}
      </td>
      <td className="pl-2.5">
        <span className="flex items-center gap-2">
          {variant.url === undefined ? (
            <span className="type-body truncate">
              {variantName(variant, index)}
            </span>
          ) : (
            <a
              className="type-body text-map-blue truncate underline-offset-2 hover:underline"
              href={variant.url}
              rel="noreferrer"
              target="_blank"
            >
              {variantName(variant, index)}
            </a>
          )}
          {was === undefined || was === price ? null : (
            <s className="text-graphite type-label shrink-0">was {was}</s>
          )}
          {details === "" ? null : (
            <span className="text-graphite type-label truncate" title={details}>
              {details}
            </span>
          )}
        </span>
      </td>
      {columns.price ? (
        <td className="figures type-body strong pl-2.5 text-right whitespace-nowrap">
          {price ?? ""}
        </td>
      ) : null}
      {columns.delivery ? (
        <td
          className={`type-body hidden truncate pl-2.5 sm:table-cell ${variant.inStock === true ? "" : "text-graphite"}`}
        >
          {deliveryOf(variant)}
        </td>
      ) : null}
      {columns.sku ? (
        <td className="text-graphite type-code hidden truncate pl-2.5 sm:table-cell">
          {variant.sku ?? ""}
        </td>
      ) : null}
    </tr>
  );
};

interface VariantTableProps {
  ago: string;
  product: ProductOutput;
  provider: string;
}

/** One product or variant reads better as label and value than as a one-row table. */
const OfferFacts = ({
  offer,
  rows,
  url,
}: {
  offer: Variant;
  rows: Detail[];
  url?: string;
}) => {
  const [image] = offer.images ?? [];

  return (
    <div className="border-rule-strong flex items-start gap-3 border-t pt-2">
      {image === undefined ? null : (
        <Image
          alt=""
          className="rounded-swatch bg-wash aspect-[4/3] h-auto w-20 shrink-0 object-cover"
          height={60}
          loading="lazy"
          referrerPolicy="no-referrer"
          src={image.url}
          unoptimized
          width={80}
        />
      )}
      <dl className="grid min-w-0 grow grid-cols-[fit-content(40%)_minmax(0,1fr)] gap-x-4 gap-y-1">
        {keyed(rows, (row) => `${row.label}:${row.value}`).map(
          ({ item: row, key }) => (
            <div className="contents" key={key}>
              <dt className="text-graphite type-label pt-0.5 wrap-anywhere">
                {row.label}
              </dt>
              <dd
                className={`figures wrap-anywhere ${row.label === "SKU" ? "type-code text-graphite" : "type-body"}`}
              >
                {row.value}
              </dd>
            </div>
          )
        )}
        {url === undefined ? null : (
          <div className="contents">
            <dt className="text-graphite type-label pt-0.5">Page</dt>
            <dd className="type-body truncate">
              <a
                className="text-map-blue underline-offset-2 hover:underline"
                href={url}
                rel="noreferrer"
                target="_blank"
              >
                {domainOf(url)}
              </a>
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
};

export const VariantTable = ({ ago, product, provider }: VariantTableProps) => {
  const [all, setAll] = useState(false);
  const { variants } = product;
  const option = optionName(variants);
  const shown = all ? variants : variants.slice(0, SHOWN);
  const hidden = variants.length - shown.length;

  const where =
    product.url === undefined ? "on the page" : `at ${domainOf(product.url)}`;

  // What the selected product states itself, never merged into its variants.
  const rows = factsOf(product);
  const selected = rows.length > 0 || variants.length === 0;
  const only = variants.length === 1 && !selected ? variants[0] : undefined;

  let heading = `Every ${option.toLowerCase()} ${where}`;

  if (selected || only !== undefined) {
    heading = `The product ${where}`;
  }

  const columns: Columns = {
    delivery: variants.some((variant) => deliveryOf(variant) !== ""),
    price: variants.some((variant) => priceText(variant.price) !== undefined),
    sku: variants.some((variant) => variant.sku !== undefined),
  };

  return (
    <section className="flex flex-col">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 pb-1.5">
        <h3 className="type-body strong">{heading}</h3>
        <span className="text-muted type-label">
          {providerLabel(provider)}, {ago}
        </span>
      </div>
      {selected ? <OfferFacts offer={product} rows={rows} /> : null}
      {selected && variants.length > 0 ? (
        <h4 className="type-label text-graphite pt-3 pb-1">Variants</h4>
      ) : null}
      {only === undefined ? null : (
        <OfferFacts offer={only} rows={factsOf(only)} url={only.url} />
      )}
      {only !== undefined || variants.length === 0 ? null : (
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="border-rule-strong text-graphite h-7 border-b text-left">
              <th className="w-8 p-0" scope="col">
                <span className="sr-only">Image</span>
              </th>
              <th className="type-label pl-2.5" scope="col">
                {option}
              </th>
              {columns.price ? (
                <th
                  className="type-label w-[104px] pl-2.5 text-right"
                  scope="col"
                >
                  Price
                </th>
              ) : null}
              {columns.delivery ? (
                <th
                  className="type-label hidden w-[120px] pl-2.5 sm:table-cell"
                  scope="col"
                >
                  Delivery
                </th>
              ) : null}
              {columns.sku ? (
                <th
                  className="type-label hidden w-[132px] pl-2.5 sm:table-cell"
                  scope="col"
                >
                  SKU
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {keyed(
              shown,
              (row) => row.sku ?? JSON.stringify(row.values ?? row.title ?? "")
            ).map(({ item: variant, key }, index) => (
              <VariantRow
                columns={columns}
                index={index}
                key={key}
                variant={variant}
              />
            ))}
          </tbody>
        </table>
      )}
      {hidden > 0 ? (
        <button
          className="hit-area text-map-blue type-label strong flex h-8 items-center self-start pl-10.5 text-left"
          onClick={() => {
            setAll(true);
          }}
          type="button"
        >
          Show {hidden} more
        </button>
      ) : null}
    </section>
  );
};

interface FieldsTableProps {
  fields: readonly Field[];
  provider: string;
  url?: string;
}

export const FieldsTable = ({ fields, provider, url }: FieldsTableProps) => {
  const urls = [
    ...new Set(
      fields.flatMap((field) => field.citations.map((citation) => citation.url))
    ),
  ];

  return (
    <section className="flex flex-col">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 pb-1.5">
        <h3 className="type-body strong">
          Values {url === undefined ? "pulled out" : `from ${domainOf(url)}`}
        </h3>
        <span className="text-muted type-label">{providerLabel(provider)}</span>
      </div>
      <dl className="border-rule-strong flex flex-col border-t">
        {fields.map((field) => (
          <div
            className="border-rule flex min-h-8 items-baseline gap-3 border-b py-1.5"
            key={field.name}
          >
            <dt className="text-graphite type-label w-24 shrink-0 sm:w-36">
              {fieldLabel(field.name)}
            </dt>
            <dd
              className={`type-body min-w-0 grow basis-0 whitespace-pre-line ${field.value === NOT_FOUND ? "text-graphite" : ""}`}
            >
              {field.value}
              {field.citations.map((citation) => (
                <span key={citation.url}>
                  {" "}
                  <Cite
                    number={urls.indexOf(citation.url) + 1}
                    url={citation.url}
                  />
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
};

interface FollowUpProps {
  disabled: boolean;
  onAsk: (question: string) => void;
  placeholder: string;
}

export const FollowUp = ({ disabled, onAsk, placeholder }: FollowUpProps) => {
  const [text, setText] = useState("");
  const ready = text.trim() !== "" && !disabled;

  return (
    <form
      className="rounded-group border-rule bg-paper shadow-hairline focus-within:border-rule-strong flex h-10 shrink-0 items-center justify-between gap-2 border pr-1.5 pl-3 transition-colors duration-150"
      onSubmit={(event) => {
        event.preventDefault();

        if (ready) {
          onAsk(text.trim());
          setText("");
        }
      }}
    >
      <input
        aria-label="Ask a follow-up"
        className="type-body caret-map-blue placeholder:text-muted h-full min-w-0 grow bg-transparent outline-none"
        onChange={(event) => {
          setText(event.target.value);
        }}
        placeholder={placeholder}
        value={text}
      />
      <button
        className="hit-area rounded-control bg-ink text-paper type-body strong flex h-7 items-center px-2.5 transition-opacity duration-150 disabled:opacity-40"
        disabled={!ready}
        type="submit"
      >
        Ask
      </button>
    </form>
  );
};
