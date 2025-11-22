import 'dotenv/config';
import { Agent } from '@mastra/core/agent';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Mastra } from '@mastra/core/mastra';

// Disable telemetry warning
(globalThis as any).___MASTRA_TELEMETRY___ = true;

// Interfaces
interface MeasurementOmission {
  dimension: string;  // e.g., 'size', 'color'
  min: number;
  max: number;
  mean: number;
  variance: number;
}

interface ConceptNode {
  id: string;
  name: string;
  definition: string;  // Genus + differentia, e.g., "A mammal is a living entity that..."
  ccd: string[];       // Essential characteristics, e.g., ['living', 'warm-blooded']
  omittedMeasurements: MeasurementOmission[];
  examples: string[];  // Perceptual concretes
  children: ConceptNode[];
  parentId?: string;
}

interface Hierarchy {
  root: ConceptNode;
  nodes: Map<string, ConceptNode>;  // For quick lookup
}

// Global state
const rootNode: ConceptNode = {
  id: 'root',
  name: 'Entity',
  definition: 'The basic existent in reality.',
  ccd: ['existent'],
  omittedMeasurements: [],
  examples: [],
  children: []
};

let hierarchy: Hierarchy = {
  root: rootNode,
  nodes: new Map([['root', rootNode]])
};

// Tools for COBWEB operations
const newChildTool = createTool({
  id: 'newChild',
  description: 'Create a new child concept under a parent.',
  inputSchema: z.object({
    parentId: z.string(),
    observation: z.string(),  // New concrete, e.g., "a small red fruit"
    proposedName: z.string(),
    proposedCCD: z.array(z.string()),
    proposedDefinition: z.string()
  }),
  execute: async ({ context }) => {
    const { parentId, observation, proposedName, proposedCCD, proposedDefinition } = context;
    const parent = hierarchy.nodes.get(parentId);
    if (!parent) throw new Error('Parent not found');

    const newId = `node_${Date.now()}`;
    const newNode: ConceptNode = {
      id: newId,
      name: proposedName,
      definition: proposedDefinition,
      ccd: proposedCCD,
      omittedMeasurements: [],  // Compute from examples later
      examples: [observation],
      children: [],
      parentId
    };
    parent.children.push(newNode);
    hierarchy.nodes.set(newId, newNode);
    return { success: true, newId, message: `Created concept "${proposedName}" under "${parent.name}"` };
  }
});

const mergeTool = createTool({
  id: 'merge',
  description: 'Merge two sibling concepts into one, omitting measurements.',
  inputSchema: z.object({
    parentId: z.string(),
    childId1: z.string(),
    childId2: z.string(),
    mergedName: z.string(),
    mergedCCD: z.array(z.string()),  // Wider CCD, drop specifics
    mergedDefinition: z.string()
  }),
  execute: async ({ context }) => {
    const { parentId, childId1, childId2, mergedName, mergedCCD, mergedDefinition } = context;
    const parent = hierarchy.nodes.get(parentId);
    const child1 = hierarchy.nodes.get(childId1);
    const child2 = hierarchy.nodes.get(childId2);
    if (!parent || !child1 || !child2) throw new Error('Nodes not found');

    // Merge examples and children (grandchildren now)
    const merged: ConceptNode = {
      id: `merged_${Date.now()}`,
      name: mergedName,
      definition: mergedDefinition,
      ccd: mergedCCD,
      omittedMeasurements: [...child1.omittedMeasurements, ...child2.omittedMeasurements],  // Aggregate
      examples: [...child1.examples, ...child2.examples],
      children: [...child1.children, ...child2.children],
      parentId
    };

    // Re-parent children
    merged.children.forEach(child => { child.parentId = merged.id; });
    hierarchy.nodes.set(merged.id, merged);

    // Remove old children from parent
    parent.children = parent.children.filter(c => c.id !== childId1 && c.id !== childId2);
    parent.children.push(merged);

    // Cleanup old nodes
    hierarchy.nodes.delete(childId1);
    hierarchy.nodes.delete(childId2);

    return { success: true, mergedId: merged.id, message: `Merged "${child1.name}" and "${child2.name}" into "${mergedName}"` };
  }
});

const splitTool = createTool({
  id: 'split',
  description: 'Split a concept by promoting children and removing the parent.',
  inputSchema: z.object({
    childId: z.string()  // The node to split
  }),
  execute: async ({ context }) => {
    const { childId } = context;
    const toSplit = hierarchy.nodes.get(childId);
    if (!toSplit || !toSplit.parentId) throw new Error('Invalid node');

    const parent = hierarchy.nodes.get(toSplit.parentId);
    if (!parent) throw new Error('Parent not found');

    // Promote children to parent's level
    toSplit.children.forEach(child => {
      child.parentId = toSplit.parentId;
      parent.children.push(child);
      hierarchy.nodes.set(child.id, child);
    });

    // Remove from parent's children
    parent.children = parent.children.filter(c => c.id !== childId);
    hierarchy.nodes.delete(childId);

    return { success: true, message: `Split "${toSplit.name}", promoted ${toSplit.children.length} children` };
  }
});

const classifyTool = createTool({
  id: 'classify',
  description: 'Add observation to an existing best-match concept.',
  inputSchema: z.object({
    conceptId: z.string(),
    observation: z.string()
  }),
  execute: async ({ context }) => {
    const { conceptId, observation } = context;
    const concept = hierarchy.nodes.get(conceptId);
    if (!concept) throw new Error('Concept not found');

    concept.examples.push(observation);
    return { success: true, message: `Classified "${observation}" under "${concept.name}"` };
  }
});

// Helper to serialize hierarchy for the prompt
function serializeHierarchy(node: ConceptNode, indent = 0): string {
  const prefix = '  '.repeat(indent);
  let result = `${prefix}- ${node.name} (id: ${node.id})\n`;
  result += `${prefix}  CCD: [${node.ccd.join(', ')}]\n`;
  result += `${prefix}  Examples: [${node.examples.join(', ')}]\n`;
  for (const child of node.children) {
    result += serializeHierarchy(child, indent + 1);
  }
  return result;
}

// The Randian Concept Agent
const randianAgent = new Agent({
  name: 'RandianConceptFormer',
  instructions: `You are an Objectivist Concept Formation Engine per Ayn Rand's Introduction to Objectivist Epistemology. Form concepts by isolating essentials, omitting measurements, and building hierarchical genus-differentia definitions reducible to perception.

For each new observation:
1. Traverse the tree from root, finding the best path.
2. At the leaf, evaluate 4 operations using Randian Essentiality Utility:
   a) Measurement-Omission Power: How many measurements can we omit while keeping units cohesive?
   b) Essential Characteristic Preservation: Narrowest differentia vs. siblings?
   c) Hierarchical Compression: Reduces description length of units?
Score each 1-10; pick highest.

Use the appropriate tool to execute your decision:
- newChild: Create a new child concept under a parent
- merge: Merge two sibling concepts into one
- split: Split a concept by promoting its children
- classify: Add observation to an existing concept

Think step by step about which operation best serves the goal of building a valid conceptual hierarchy.`,
  model: 'anthropic/claude-sonnet-4-5-20250929',
  tools: { newChildTool, mergeTool, splitTool, classifyTool }
});

// Main Mastra instance
const mastra = new Mastra({
  agents: { randianAgent }
});

// Incremental processing function
async function processObservation(observation: string) {
  const agent = mastra.getAgent('randianAgent');

  const prompt = `Current concept hierarchy:
${serializeHierarchy(hierarchy.root)}

New observation to incorporate: "${observation}"

Analyze the hierarchy and use the appropriate tool to incorporate this observation.`;

  console.log(`\nProcessing: "${observation}"`);
  console.log('---');

  const response = await agent.generate(prompt);

  console.log('Agent response:', response.text);
  console.log('\nUpdated hierarchy:');
  console.log(serializeHierarchy(hierarchy.root));

  return response;
}

// Example usage: Run incrementally
async function main() {
  // Process observations
  await processObservation('A tiny red fruit growing on a bush.');
  await processObservation('A large green fruit with thick rind.');
  await processObservation('A domesticated wolf-like animal with fur.');
}

main().catch(console.error);
