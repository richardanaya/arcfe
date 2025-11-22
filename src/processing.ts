// Observation processing for Randian Concept Formation Engine

import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import { Decision, DecisionOutput, ExtractionOutput, Hierarchy, PreMergeParams, UsageStats } from './types.js';
import { executeNewChild, executeMerge, executeSplit, executeClassify, findUnhealthyNodes, buildHierarchyPrompt } from './hierarchy.js';
import { trackUsage, saveData } from './storage.js';
import { mastra, DecisionSchema, ExtractionSchema } from './agents.js';

// Process a single observation
export async function processObservation(
  observation: string,
  hierarchy: Hierarchy,
  decisions: Decision[],
  usage: UsageStats,
  storagePath?: string
): Promise<{
  decision: DecisionOutput;
  result: string;
  preMergeCount: number;
  preMergeResults: string[]
}> {
  const agent = mastra.getAgent('randianAgent');

  // Check hierarchy health to inform the agent
  const unhealthyNodes = findUnhealthyNodes(hierarchy);

  let healthWarning = '';
  if (unhealthyNodes.length > 0) {
    healthWarning = `\n\nHIERARCHY VIOLATIONS DETECTED - USE preMerges TO FIX:\n`;
    for (const node of unhealthyNodes) {
      healthWarning += `- "${node.nodeName}" has ${node.childCount} children: ${node.children.join(', ')}\n`;
    }
    healthWarning += `\nYou MUST include preMerges to fix these violations before your main operation.`;
  }

  const prompt = `CURRENT CONCEPTUAL HIERARCHY:
${buildHierarchyPrompt(hierarchy.root)}
${healthWarning}

NEW PERCEPTUAL CONCRETE: "${observation}"

Analyze this observation according to Objectivist epistemology.

IMPORTANT: If any node has 7+ children, use the "preMerges" array to merge related siblings BEFORE your main operation. You can include multiple pre-merges to fix the hierarchy, then classify or add the observation.

Determine whether it differs from existing concepts by MEASUREMENT or by KIND, then choose the appropriate operation.`;

  const response = await agent.generate(prompt, {
    output: DecisionSchema
  });

  // Track usage
  trackUsage(response, usage);

  const decision = response.object as DecisionOutput;

  // Validate decision structure
  if (!decision) {
    throw new Error('No decision returned from agent');
  }
  if (!decision.operation) {
    throw new Error('No operation specified in decision');
  }
  if (!decision.params) {
    throw new Error(`No params provided for ${decision.operation} operation`);
  }

  let result: string;
  const results: string[] = [];
  const preMergeResults: string[] = [];
  let preMergeCount = 0;

  // Execute pre-merges first to fix hierarchy
  if (decision.preMerges && decision.preMerges.length > 0) {
    for (const preMerge of decision.preMerges) {
      if (!preMerge) {
        results.push(`PRE-MERGE FAILED: Invalid preMerge entry`);
        continue;
      }
      try {
        const mergeResult = executeMerge(hierarchy, {
          parentId: preMerge.parentId,
          childId1: preMerge.childId1,
          childId2: preMerge.childId2,
          mergedName: preMerge.mergedName,
          mergedDifferentia: preMerge.mergedDifferentia,
          mergedCCD: preMerge.mergedCCD
        }, []);
        results.push(`PRE-MERGE: ${mergeResult}`);
        preMergeResults.push(preMerge.mergedName || 'Unknown');
        preMergeCount++;
      } catch (err: any) {
        results.push(`PRE-MERGE FAILED: ${err.message}`);
      }
    }
  }

  // Execute main operation
  try {
    switch (decision.operation) {
      case 'newChild':
        result = executeNewChild(hierarchy, decision.params, observation, decision.omittedMeasurements || []);
        break;
      case 'merge':
        result = executeMerge(hierarchy, decision.params, decision.omittedMeasurements || []);
        break;
      case 'split':
        result = executeSplit(hierarchy, decision.params);
        break;
      case 'classify':
        result = executeClassify(hierarchy, decision.params, observation);
        break;
      default:
        throw new Error(`Unknown operation: ${decision.operation}`);
    }
  } catch (opErr: any) {
    throw new Error(`${decision.operation} failed: ${opErr.message}. Params: ${JSON.stringify(decision.params)}`);
  }

  results.push(result);
  result = results.join('\n');

  // Record decision
  const decisionRecord: Decision = {
    timestamp: new Date().toISOString(),
    observation,
    operation: decision.operation,
    reasoning: decision.reasoning,
    scores: decision.scores,
    omittedMeasurements: decision.omittedMeasurements,
    result
  };
  decisions.push(decisionRecord);

  // Save to storage
  if (storagePath) {
    saveData(hierarchy, decisions, usage, storagePath);
  }

  return { decision, result, preMergeCount, preMergeResults };
}

// Extract observations from document
export async function extractFromDocument(
  content: string,
  usage: UsageStats
): Promise<ExtractionOutput> {
  const agent = mastra.getAgent('extractionAgent');

  const prompt = `Extract all perceptual concretes from this document:

---
${content}
---

Return a list of specific, observable things described in the text.`;

  const response = await agent.generate(prompt, {
    output: ExtractionSchema
  });

  // Track usage
  trackUsage(response, usage);

  return response.object as ExtractionOutput;
}

// Extract observations from image
export async function extractFromImage(
  imageSource: string,
  usage: UsageStats
): Promise<ExtractionOutput> {
  const agent = mastra.getAgent('extractionAgent');

  let imageBuffer: Buffer;

  // Check if it's a URL or file path
  if (imageSource.startsWith('http://') || imageSource.startsWith('https://')) {
    // Fetch image from URL
    const response = await fetch(imageSource);
    if (!response.ok) {
      throw new Error(`Failed to fetch image: ${response.statusText}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    imageBuffer = Buffer.from(arrayBuffer);
  } else {
    // Local file
    const absolutePath = path.isAbsolute(imageSource)
      ? imageSource
      : path.join(process.cwd(), imageSource);

    imageBuffer = fs.readFileSync(absolutePath);
  }

  // Convert to PNG using sharp
  const pngBuffer = await sharp(imageBuffer)
    .png()
    .toBuffer();

  const base64 = pngBuffer.toString('base64');

  const imageContent = {
    type: 'image',
    image: `data:image/png;base64,${base64}`
  };

  // Build message with role and content array
  const message = {
    role: 'user' as const,
    content: [
      imageContent,
      {
        type: 'text',
        text: `Describe everything you can observe in this image in detail. Then extract all perceptual concretes - specific, observable things with their particular qualities (colors, sizes, positions, actions, textures, etc.).

Return a list of specific observations that could be directly perceived.`
      }
    ]
  };

  const agentResponse = await agent.generate([message] as any, {
    output: ExtractionSchema
  });

  // Track usage
  trackUsage(agentResponse, usage);

  return agentResponse.object as ExtractionOutput;
}

// Ayn Rand-style commentary for each operation
export const COMMENTARY: Record<string, string[]> = {
  newChild: [
    "A new distinction emerges from the chaos of the perceptual.",
    "The mind carves reality at its joints.",
    "Differentiation: the first act of a rational consciousness.",
    "To identify is to know. A new concept is born.",
    "The fog lifts. Another entity stands clearly defined."
  ],
  classify: [
    "Another instance recognized. The concept grows stronger.",
    "Unit-economy achieved. The mind grasps more with less.",
    "Pattern recognized. Reality confirms the abstraction.",
    "The concrete finds its proper place in the hierarchy.",
    "Integration complete. The unit joins its kind."
  ],
  merge: [
    "What seemed different reveals deeper unity.",
    "The mind ascends to a higher abstraction.",
    "Apparent distinctions dissolve into essential similarity.",
    "A broader concept emerges. Unit-economy increases.",
    "The hierarchy deepens. Understanding grows."
  ],
  split: [
    "Error corrected. False unity exposed.",
    "What seemed alike reveals essential difference.",
    "The mind refines its grasp on reality.",
    "A mistaken integration undone. Clarity restored.",
    "Precision demands we recognize true distinctions."
  ]
};

// Get random commentary for an operation
export function getCommentary(operation: string): string {
  const comments = COMMENTARY[operation] || COMMENTARY.classify;
  return comments[Math.floor(Math.random() * comments.length)];
}

// Ayn Rand quotes on epistemology
export const QUOTES = [
  "A concept is a mental integration of two or more units possessing the same distinguishing characteristic(s), with their particular measurements omitted.",
  "The task of man's consciousness is to perceive reality, not to create or invent it.",
  "Concepts are not arbitrary groupings, but objective integrations based on observed similarities and differences.",
  "Unit-economy is the purpose of concepts: to reduce countless concretes to single mental units.",
  "To define is to identify in terms of genus and differentia.",
  "Measurement is the identification of a relationship in numerical terms.",
  "The process of concept-formation is the process of observing differences and similarities.",
  "Every concept stands for a number of propositions.",
  "Abstractions as such do not exist: they are merely man's epistemological method of perceiving that which exists.",
  "The process of forming a concept is not complete until one has established the definition.",
  "Words transform concepts into mental entities.",
  "Knowledge is not acquired by arbitrary faith, but by observation, logic, and proof."
];

// Get random quote
export function getRandomQuote(): string {
  return QUOTES[Math.floor(Math.random() * QUOTES.length)];
}
