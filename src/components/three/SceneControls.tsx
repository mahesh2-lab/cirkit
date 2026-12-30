import { useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, Play, Square, X } from "lucide-react";
import { circuitLessons, getCircuitLesson, type CircuitLesson } from "../../content/lessons";
import { useCircuitStore } from "../../store/useCircuitStore";
import styles from "./Workspace3D.module.css";

export function lessonSteps(lesson: CircuitLesson) {
  const steps = lesson.sections.flatMap((section) => section.steps ?? []);
  return steps.length ? steps : lesson.sections.map((section) => section.heading);
}

export function LessonGuide({ slug }: { slug?: string }) {
  const [lesson, setLesson] = useState(() => getCircuitLesson(slug ?? ""));
  const [step, setStep] = useState(0);
  const steps = lesson && lessonSteps(lesson);
  return (
    <>
      <label className={styles.lesson}>
        {lesson ? <b>{circuitLessons.indexOf(lesson) + 1}</b> : <BookOpen size={16} />}
        <span>{lesson?.title ?? "Lessons"}</span>
        <select
          aria-label="Choose lesson"
          value={lesson?.slug ?? ""}
          onChange={(event) => {
            setLesson(getCircuitLesson(event.target.value));
            setStep(0);
          }}
        >
          <option value="">Free workspace</option>
          {circuitLessons.map((l) => (
            <option key={l.slug} value={l.slug}>
              {l.title}
            </option>
          ))}
        </select>
      </label>
      {steps && (
        <section className={styles.step} aria-label="Lesson progress">
          <div>
            <strong>
              STEP {step + 1} / {steps.length}
            </strong>
            <button aria-label="Previous step" disabled={!step} onClick={() => setStep(step - 1)}>
              <ChevronLeft size={15} />
            </button>
            <button aria-label="Next step" disabled={step === steps.length - 1} onClick={() => setStep(step + 1)}>
              <ChevronRight size={15} />
            </button>
            <button aria-label="Close lesson" onClick={() => setLesson(undefined)}>
              <X size={15} />
            </button>
          </div>
          <span aria-live="polite" key={step}>
            {steps[step]}
          </span>
          <progress value={step + 1} max={steps.length} aria-label="Step progress" />
        </section>
      )}
    </>
  );
}

export function SimulationControls() {
  const running = useCircuitStore((s) => s.isSimulating);
  const pending = useCircuitStore((s) => s.simulationPending);
  const warning = useCircuitStore((s) => s.simulationResult?.warnings[0]?.message);
  const toggle = useCircuitStore((s) => s.toggleSimulation);
  return (
    <>
      <button
        type="button"
        className={styles.run}
        aria-label={running ? "Stop simulation" : "Start simulation"}
        onClick={toggle}
      >
        {running ? <Square size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
        {running ? (pending ? "Stop (starting)" : "Stop") : "Run"}
      </button>
      {running && warning && <output className={styles.warning}>{warning}</output>}
    </>
  );
}
