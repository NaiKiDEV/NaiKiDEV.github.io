import type { APIRoute, GetStaticPaths } from "astro";
import { getEntries, type Entry } from "../../lib/library";
import { renderCard } from "../../og/card";
import { ogName } from "../../og/name";

export const getStaticPaths = (async () => {
  const entries = await getEntries();
  return [
    ...entries.map((entry) => ({ params: { name: ogName(entry.key) }, props: { entry } })),
    { params: { name: "site" }, props: { entry: null } },
  ];
}) satisfies GetStaticPaths;

export const GET: APIRoute<{ entry: Entry | null }> = async ({ props }) => {
  const png = await renderCard(props.entry);
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png" } });
};
