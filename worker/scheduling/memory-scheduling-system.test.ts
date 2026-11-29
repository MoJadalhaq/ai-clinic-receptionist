import { MemorySchedulingSystem } from "./memory-scheduling-system.ts";
import { describeSchedulingContract } from "./scheduling.contract.ts";

describeSchedulingContract({
  name: "MemorySchedulingSystem",
  load: async (seed) => new MemorySchedulingSystem(seed),
});
