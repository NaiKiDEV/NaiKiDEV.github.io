import { useState } from "react";
import { PreviewFrame, useGrowStage, type StageName } from "../kit/PreviewFrame";
import { installServer, resetServer, setLatency } from "./server";
import { App as One } from "./stages/1/App";
import { App as Two } from "./stages/2/App";
import { App as Three } from "./stages/3/App";
import { App as Four } from "./stages/4/App";
import { App as Five } from "./stages/5/App";
import "./app.css";

const APPS = [One, Two, Three, Four, Five];
const SPEEDS = [
  { label: "100 ms", ms: 100 },
  { label: "1.2 s", ms: 1200 },
];

interface Props {
  readonly stages: readonly StageName[];
}

export default function Preview({ stages }: Props) {
  useState(() => {
    if (typeof window !== "undefined") installServer();
    return true;
  });
  const [stage, setStage] = useGrowStage(APPS.length);
  const [speed, setSpeed] = useState(SPEEDS[0]!.ms);
  const [run, setRun] = useState(0);
  const App = APPS[stage - 1] ?? One;

  const changeSpeed = (ms: number) => {
    setLatency(ms);
    setSpeed(ms);
  };

  const reset = () => {
    resetServer();
    setRun((r) => r + 1);
  };

  return (
    <PreviewFrame
      stages={stages}
      stage={stage}
      onStage={setStage}
      speeds={SPEEDS}
      speed={speed}
      onSpeed={changeSpeed}
      onReset={reset}
    >
      <div className="rb">
        <App key={`${stage}-${run}`} />
      </div>
    </PreviewFrame>
  );
}
