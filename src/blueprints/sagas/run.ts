import type { BlueprintRuntime, Runner } from "../kit/types";
import { choreo } from "./choreo";
import type { Flow } from "./common";
import { managed } from "./managed";
import { one } from "./one";
import { view } from "./view";
import type { SagaWorld, Scenario } from "./world";

const flows: Readonly<Record<string, Flow<SagaWorld>>> = { one, choreo, pm: managed };
const worlds = new Map<string, SagaWorld>();

function world(variant: string, scenario?: Scenario): SagaWorld {
  let w = scenario ? undefined : worlds.get(variant);
  if (!w) {
    w = flows[variant]!.start(scenario ?? "order");
    worlds.set(variant, w);
  }
  return w;
}

const play = (scenario: Scenario): Runner => async (ctx) => {
  await ctx.wait(0);
  await flows[ctx.variant]!.run(ctx, world(ctx.variant, scenario), scenario);
};

export const runtime: BlueprintRuntime = {
  scenarios: { order: play("order"), declined: play("declined"), timeout: play("timeout"), twice: play("twice") },
  view: (variant) => view(world(variant)),
};
