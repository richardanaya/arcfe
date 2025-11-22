// Storage and serialization for Randian Concept Formation Engine

import * as fs from 'fs';
import * as path from 'path';
import { ConceptNode, Decision, Hierarchy, StorageData, UsageStats } from './types.js';
import { createInitialHierarchy } from './hierarchy.js';

// Default storage path
export const DEFAULT_STORAGE_PATH = path.join(process.cwd(), 'knowledge-graph.json');

// Claude Sonnet 4.5 pricing (per million tokens)
export const PRICING = {
  input: 3.00,   // $3 per million input tokens
  output: 15.00  // $15 per million output tokens
};

// Calculate cost from token counts
export function calculateCost(inputTokens: number, outputTokens: number): number {
  return (inputTokens * PRICING.input / 1_000_000) + (outputTokens * PRICING.output / 1_000_000);
}

// Serialize hierarchy for storage
export function serializeForStorage(
  hierarchy: Hierarchy,
  decisions: Decision[],
  usage: UsageStats
): StorageData {
  const nodesArray: [string, any][] = [];
  hierarchy.nodes.forEach((node, id) => {
    nodesArray.push([id, {
      ...node,
      children: node.children.map(c => c.id)
    }]);
  });
  return { rootId: hierarchy.root.id, nodes: nodesArray, decisions, usage };
}

// Deserialize hierarchy from storage
export function deserializeFromStorage(data: StorageData): {
  hierarchy: Hierarchy;
  decisions: Decision[];
  usage: UsageStats;
} {
  const nodesMap = new Map<string, ConceptNode>();

  // First pass: create all nodes without children
  for (const [id, nodeData] of data.nodes) {
    nodesMap.set(id, { ...nodeData, children: [] });
  }

  // Second pass: link children
  for (const [id, nodeData] of data.nodes) {
    const node = nodesMap.get(id)!;
    // Filter out any undefined children (in case of corrupted data)
    node.children = nodeData.children
      .map((childId: string) => nodesMap.get(childId))
      .filter((child: ConceptNode | undefined): child is ConceptNode => child !== undefined);
  }

  return {
    hierarchy: { root: nodesMap.get(data.rootId)!, nodes: nodesMap },
    decisions: data.decisions || [],
    usage: data.usage || { totalInputTokens: 0, totalOutputTokens: 0, totalCost: 0, callCount: 0 }
  };
}

// Load data from file
export function loadData(storagePath: string = DEFAULT_STORAGE_PATH): {
  hierarchy: Hierarchy;
  decisions: Decision[];
  usage: UsageStats;
} {
  if (fs.existsSync(storagePath)) {
    try {
      const data = JSON.parse(fs.readFileSync(storagePath, 'utf-8'));
      return deserializeFromStorage(data);
    } catch (e) {
      // Fall through to create initial hierarchy
    }
  }

  return {
    hierarchy: createInitialHierarchy(),
    decisions: [],
    usage: { totalInputTokens: 0, totalOutputTokens: 0, totalCost: 0, callCount: 0 }
  };
}

// Save data to file
export function saveData(
  hierarchy: Hierarchy,
  decisions: Decision[],
  usage: UsageStats,
  storagePath: string = DEFAULT_STORAGE_PATH
): void {
  fs.writeFileSync(
    storagePath,
    JSON.stringify(serializeForStorage(hierarchy, decisions, usage), null, 2)
  );
}

// Track usage from API response
export function trackUsage(response: any, usage: UsageStats): void {
  if (response.usage) {
    // Handle different possible field names from various APIs
    const inputTokens = response.usage.promptTokens
      || response.usage.prompt_tokens
      || response.usage.inputTokens
      || response.usage.input_tokens
      || 0;
    const outputTokens = response.usage.completionTokens
      || response.usage.completion_tokens
      || response.usage.outputTokens
      || response.usage.output_tokens
      || 0;
    const cost = calculateCost(inputTokens, outputTokens);

    usage.totalInputTokens += inputTokens;
    usage.totalOutputTokens += outputTokens;
    usage.totalCost += cost;
    usage.callCount += 1;
  }
}

// Format cost for display
export function formatCost(cost: number): string {
  if (cost < 0.01) {
    return `$${(cost * 100).toFixed(2)}¢`;
  }
  return `$${cost.toFixed(4)}`;
}

// Get files in directory for file browser
export function getFilesInDirectory(dirPath: string): { label: string; value: string; isDirectory: boolean }[] {
  const items: { label: string; value: string; isDirectory: boolean }[] = [];

  // Add parent directory option (unless at root)
  if (dirPath !== '/') {
    items.push({
      label: '📁 ..',
      value: path.dirname(dirPath),
      isDirectory: true
    });
  }

  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });

    // Sort: directories first, then files
    const sorted = entries.sort((a, b) => {
      if (a.isDirectory() && !b.isDirectory()) return -1;
      if (!a.isDirectory() && b.isDirectory()) return 1;
      return a.name.localeCompare(b.name);
    });

    for (const entry of sorted) {
      // Skip hidden files
      if (entry.name.startsWith('.')) continue;

      const fullPath = path.join(dirPath, entry.name);

      if (entry.isDirectory()) {
        items.push({
          label: `📁 ${entry.name}`,
          value: fullPath,
          isDirectory: true
        });
      } else if (entry.name.endsWith('.txt') || entry.name.endsWith('.md')) {
        items.push({
          label: `📄 ${entry.name}`,
          value: fullPath,
          isDirectory: false
        });
      }
    }
  } catch (e) {
    // Permission denied or other error
  }

  return items;
}
