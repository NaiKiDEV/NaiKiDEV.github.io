import type { Cutaway } from "../kit/types";
import type { LoopPreset } from "./preset";

export const cutaway: Cutaway<LoopPreset> = {
  slug: "fixed-timestep-game-loops",
  title: "Fixed-timestep game loops",
  summary: "How a game loop advances its simulation in steps of one length whatever the frame rate, what it draws between two steps, and what it does when it can't keep up.",
  topics: ["games"],
  order: 1,
  intro: [
    "A game loop is the outer loop of a real-time program: each pass reads input, updates the simulation and renders the result. A fixed-timestep loop advances the simulation in steps of one length, chosen in advance, and carries the time that doesn't fill a whole step over to the next frame. The simulation's results then depend only on how much time has passed and not on how that time was split into frames, which a loop that steps by each frame's measured duration can't promise.",
    "Fixed-timestep loops differ in what a frame draws when it falls between two steps (the latest step, a blend of the last two, or a prediction past the latest) and in what they do when a frame needs more steps than there's time for.",
    "The example is a box with a bouncing ball, a fast puck sliding along the floor toward a thin wall, and a weight hanging on a stiff spring.",
  ],
  visual: { label: "World and timeline" },
  sections: [
    {
      id: "the-game-loop",
      title: "The game loop",
      body: [
        "A game loop repeats three phases for as long as the game runs. It collects the input that arrived since the previous pass, updates the simulation, and renders a picture of the updated state. One pass is a [[frames|frame]], and the frame rate is the number of frames completed per second.",
        "How long a frame takes depends on how long the update and the render take, on the display's refresh when rendering waits for it, and on whatever else the machine is doing, so the frame rate differs between machines and changes from moment to moment on one machine. Anything the update does once per frame therefore happens at a rate the game doesn't control.",
      ],
      preset: { variant: "variable", pattern: "60", at: 1, play: true },
    },
    {
      id: "delta-time",
      title: "Delta time",
      body: [
        "Delta time is the time from the start of the previous frame to the start of this one. An update that multiplies every rate of change by delta time, such as a velocity in metres per second, moves a body the same distance per second at any frame rate. Without it, a body that moves a fixed distance per frame moves twice as fast when the frame rate doubles.",
        "A loop that passes delta time to the update has a variable timestep: each update advances the simulation by a different amount of time, the length of the frame before it. Anything whose result depends only on the total time that has passed, such as a timer or a [[puck|body moving at a constant speed]], comes out the same at every frame rate, apart from rounding.",
      ],
      preset: { variant: "variable", pattern: "irregular", at: 1.5, play: true },
    },
    {
      id: "frame-rate-dependence",
      title: "Results that depend on the frame rate",
      body: [
        "Most physics results depend on the path a body takes, not only on the time that has passed. A step computes each body's motion from the forces at one moment and applies it over the whole step, so wherever forces or velocities change during the step, the body ends up slightly off its true path, and the error depends on the step's length. A [[spring|stiff spring]] oscillates at a slightly different rate at each frame rate. With semi-implicit Euler, which updates the velocity first and then moves the body by the new velocity, a spring stays stable only while the step is shorter than about a third of its period, so one long frame can throw it far out of its normal range.",
        "Discrete collision detection tests where each step ends, so a [[puck|fast body]] that moves further in one step than the [[wall|thickness of a wall]] plus its own size passes through without a collision ever being detected. This is called tunnelling. Physics engines offer continuous collision detection for such bodies, which tests the path swept during the step instead of only its end, at a higher cost per body. Both effects tie the outcome to the sequence of frame times, which differs between machines and between two runs on the same machine.",
      ],
      preset: { variant: "variable", pattern: "hitch", at: 2.4 },
    },
    {
      id: "fixed-timestep",
      title: "A fixed timestep with an accumulator",
      body: [
        "A fixed-timestep loop advances the simulation in [[steps|steps]] of one length, chosen in advance, and uses delta time only to decide how many steps to run. Each frame adds its delta time to an [[acc|accumulator]], then runs a step and subtracts one step's length for as long as the accumulator holds at least a whole step. The remainder, less than one step, stays in the accumulator for the next frame.",
        "A frame can therefore run several steps or none. When the frame rate is below the step rate, some frames run two steps or more, and when it's above, some frames run none. Every step is the same calculation on the same length, and the number of steps follows the time that has passed, so the simulation reaches the same state after the same time however that time was split into frames. Glenn Fiedler describes this loop, and interpolation between its steps, in [Fix Your Timestep!](https://gafferongames.com/post/fix_your_timestep/) (2004).",
      ],
      preset: { variant: "fixed", pattern: "30", at: 1.5 },
    },
    {
      id: "latest-step",
      title: "Drawing the latest step",
      body: [
        "A loop that draws the state after the latest step shows the simulation as it was when that step ended, which is up to one step earlier than the frame. How much earlier changes from frame to frame, so a body moving at a constant speed is drawn at uneven intervals and appears to stutter whenever neither rate is a whole multiple of the other. When frames come faster than steps, consecutive frames draw the same state and add nothing to the motion.",
        "Equal rates don't avoid this. Real frame times vary slightly around the refresh rate, so when the accumulator's remainder is close to zero, one frame can fall slightly short of a step and run none, and the next then holds enough for two. Bevy's fixed step defaults to 64 per second instead of 60 for this reason.",
      ],
      preset: { variant: "fixed", pattern: "60", at: 1.5, play: true },
    },
    {
      id: "interpolation",
      title: "Interpolation",
      body: [
        "Interpolation draws a blend of the [[states|previous and current states]], the states after the last two steps. The [[factor|interpolation factor]] is the time left in the accumulator divided by the step length, from 0 up to but not including 1, and each body is drawn that fraction of the way from its previous position to its current one. The [[drawn|drawn state]] is then always one step behind the frame's own time, so from one frame to the next it advances by that frame's delta time, and a body moving at a constant speed is drawn moving evenly.",
        "The cost is that step of delay, on top of the time the frame takes to reach the display, and keeping the previous state of everything that's drawn. Unity's manual gives its interpolation mode a lag of one physics update, and Godot has had physics interpolation as a project setting, off by default, since version 4.3 for 2D and 4.4 for 3D.",
      ],
      preset: { variant: "interpolated", pattern: "144", at: 1.5139, states: true },
    },
    {
      id: "extrapolation",
      title: "Extrapolation",
      body: [
        "Extrapolation draws a prediction instead. Each body is moved forward from the current state by its velocity, for the time left in the accumulator, so the [[drawn|drawn state]] matches the frame's own time, with no added delay and no previous state to keep. The prediction knows nothing about what happens during that time, so a body about to hit a [[wall|wall]] is drawn partly inside it, and a body that is turning or slowing down is drawn past where it will be, until the next step corrects it.",
        "Unity offers both modes per rigidbody, and its manual describes an extrapolated body as appearing slightly ahead of where it should be. I'd use interpolation by default and extrapolation only where the delay shows and the bodies rarely change direction suddenly.",
      ],
      preset: { variant: "extrapolated", pattern: "60", at: 2.0333, states: true },
    },
    {
      id: "falling-behind",
      title: "Falling behind",
      body: [
        "Each step takes processor time. If a step takes longer to compute than the time it simulates, a frame that runs several steps lasts longer than the time those steps covered. The next frame then finds more time in the accumulator and runs more steps, and [[frames|frame times]] keep growing until the game stops responding. Fiedler calls this the spiral of death, and Godot's documentation uses the same name.",
        "A hitch, a single long frame caused by loading or by the operating system, leaves many steps' worth of time in the accumulator at once. The next frame runs all of them, and the world jumps forward by the length of the hitch in one frame.",
      ],
      preset: { variant: "fixed", pattern: "slow", at: 0.9 },
    },
    {
      id: "capping",
      title: "Capping steps per frame",
      body: [
        "A cap on the number of steps per frame breaks that feedback. When a frame reaches the cap, the loop discards the whole steps still in the accumulator and keeps only the remainder, so that time is [[dropped|never simulated]]. The game then runs slower than real time for as long as it can't keep up, instead of falling further behind, and after a hitch the world advances by at most the cap's worth of steps instead of jumping by the whole hitch.",
        "Engines put the limit in different places. Godot limits the steps per frame, 8 by default, and its documentation says the game appears to slow down once the frame rate falls below an eighth of the tick rate. Unity's maximum allowed timestep, a third of a second by default, limits how much time the physics simulates in one frame, and Bevy limits how much time one update can add to its clock, 250 milliseconds by default. Fiedler's loop clamps the measured frame time to a quarter of a second before adding it to the accumulator.",
      ],
      preset: { variant: "capped", pattern: "slow", at: 0.9 },
    },
    {
      id: "step-length",
      title: "Choosing the step length",
      body: [
        "A shorter step is more accurate: integration error shrinks, a stiffer spring stays stable, and a body has to move faster to tunnel through a wall. It also costs more, since the processor time spent on the simulation grows with the number of steps per second, and a loop with expensive steps starts falling behind sooner. A longer step is cheaper but coarser, and with interpolation it adds more delay, since every frame is drawn one step behind.",
        "Unity's fixed timestep defaults to 0.02 seconds, 50 steps per second, Godot's physics runs at 60 ticks per second, and Bevy's fixed step at 64 per second. Unreal Engine's physics substepping takes a different approach: it splits each frame's delta time into equal substeps no longer than a set maximum, which keeps every step short but lets the step length change from frame to frame.",
      ],
      preset: { variant: "interpolated", pattern: "60", at: 1.5, step: "40", play: true },
    },
    {
      id: "what-runs",
      title: "What runs on the fixed step",
      body: [
        "Only work whose result must not depend on the frame rate needs the fixed step: physics, and the gameplay code that reads or changes physics state, such as applying forces or reacting to contacts. Work that only affects what's drawn, such as animation blending, the camera and the interface, can run once per frame on delta time. Running it per step would do it several times in a frame with several steps and not at all in a frame with none.",
        "Engines give the two kinds of work separate entry points. Unity has one callback that runs on the fixed step, zero, one or several times per frame, and another that runs once per frame. An entity component system can put the fixed-step systems in a stage of the schedule that each frame runs zero or more times; Bevy runs its fixed-step schedule in a loop until the accumulated time is used up. How systems are ordered within a stage is covered in [Scheduling ECS systems](/cutaways/scheduling-ecs-systems/).",
      ],
      preset: { variant: "interpolated", pattern: "irregular", at: 1.5, play: true },
    },
    {
      id: "input",
      title: "Input and the step",
      body: [
        "Input is read once per frame, but steps consume it, and a frame can run several steps or none. A held state, such as a button that's down or a stick's position, can be read by every step. A one-off event, such as a button press, has to reach exactly one step: if every step in the frame applied it, a jump would fire twice in a frame with two steps, and a frame with no steps has to keep it for a later one. A loop can queue such events and let the next step take them.",
        "Input reaches the simulation only at the next step, so the delay before a response depends on where the input falls between two steps, and interpolation adds another step before it's drawn. A longer step makes both delays longer.",
      ],
      preset: { variant: "fixed", pattern: "144", at: 1.5139 },
    },
    {
      id: "determinism",
      title: "Determinism",
      body: [
        "A simulation is deterministic when the same starting state and the same inputs, applied at the same steps, give the same result on every run. A fixed timestep is a precondition, because with a variable one the results depend on frame times that differ from run to run. A deterministic simulation can reproduce a session from its inputs alone, which is what replays stored as recorded inputs and lockstep networking rely on.",
        "A fixed step isn't enough by itself. IEEE 754 floating point requires addition, subtraction, multiplication, division and square root to be correctly rounded, so each gives the same result on any machine that follows it. Rounding still makes a result depend on the order of operations, though, and functions such as sine aren't specified exactly, so maths libraries can differ. Compiler settings that reorder operations or fuse a multiply and an add into one instruction change results between builds. Iteration order matters for the same reason: resolving contacts or running conflicting systems in a different order changes the outcome.",
      ],
      preset: { variant: "fixed", pattern: "irregular", at: 2.935 },
    },
  ],
};
