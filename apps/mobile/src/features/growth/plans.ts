import type { MissionCategory } from "@saporb/contracts";
import {
  addMissionSteps,
  addModules,
  createLearningPlan,
  createMissionPlan,
  deleteMission,
  deleteMissionStep,
  deleteModule,
  deleteSubject,
  listMissions,
  listSubjects,
  updateMission,
  updateMissionStep,
  updateModule,
  updateSubject,
  XP_REWARDS,
} from "@saporb/core";
import { useEffect, useState } from "react";
import { useApp } from "../../state/AppProvider";

export type PlanKind = "learning" | "mission";

export interface PlanStep {
  id: string;
  title: string;
  notes: string;
  completed: boolean;
}

export interface Plan {
  id: string;
  title: string;
  description: string;
  steps: PlanStep[];
  completed: number;
  category?: MissionCategory;
  deadline?: string;
  daysLeft?: number;
}

export interface PlanInput {
  title: string;
  description: string;
  category: MissionCategory;
  deadline: string;
}

export const planKind = (value: string | undefined): PlanKind =>
  value === "mission" ? "mission" : "learning";
export const planModule = (kind: PlanKind) => (kind === "learning" ? "learning" : "goals");
export const stepXp = (kind: PlanKind) => (kind === "learning" ? XP_REWARDS.module : XP_REWARDS.step);

/** Presents learning subjects and missions through one shape. */
export function usePlans(kind: PlanKind, id?: string): Plan[] | null {
  const { run, revision } = useApp();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision triggers reloads.
  useEffect(() => {
    let active = true;
    const input = id ? { id } : {};
    const load: Promise<Plan[]> =
      kind === "learning"
        ? run(listSubjects, input).then((rows) =>
            rows.map((subject) => ({
              id: subject.id,
              title: subject.name,
              description: subject.description,
              steps: subject.modules,
              completed: subject.completed,
            })),
          )
        : run(listMissions, input);
    load.then(
      (rows) => active && setPlans(rows),
      (cause) => console.error(cause),
    );
    return () => {
      active = false;
    };
  }, [run, revision, kind, id]);
  return plans;
}

export function usePlanActions(kind: PlanKind) {
  const { run } = useApp();
  const learning = kind === "learning";
  return {
    create: async (input: PlanInput, steps: { title: string; notes?: string }[] = []) =>
      learning
        ? (
            await run(createLearningPlan, {
              name: input.title,
              description: input.description,
              modules: steps,
            })
          ).id
        : (await run(createMissionPlan, { ...input, steps })).id,
    update: async (id: string, input: PlanInput) => {
      if (learning) await run(updateSubject, { id, name: input.title, description: input.description });
      else await run(updateMission, { id, ...input });
    },
    remove: async (id: string) => {
      await run(learning ? deleteSubject : deleteMission, { id });
    },
    addSteps: async (id: string, steps: { title: string; notes?: string }[]) => {
      if (learning) await run(addModules, { subjectId: id, modules: steps });
      else await run(addMissionSteps, { missionId: id, steps });
    },
    updateStep: async (id: string, changes: Partial<Omit<PlanStep, "id">>) => {
      await run(learning ? updateModule : updateMissionStep, { id, ...changes });
    },
    removeStep: async (id: string) => {
      await run(learning ? deleteModule : deleteMissionStep, { id });
    },
  };
}
