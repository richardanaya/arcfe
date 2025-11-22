// Hierarchy operations for Randian Concept Formation Engine

import { ConceptNode, Hierarchy, OmittedMeasurement, OperationParams } from './types.js';

// Create initial hierarchy with Entity root
export function createInitialHierarchy(): Hierarchy {
  const rootNode: ConceptNode = {
    id: 'root',
    name: 'Entity',
    genus: '',
    differentia: 'that which exists',
    ccd: ['existent'],
    omittedMeasurements: [],
    examples: [],
    children: []
  };

  return {
    root: rootNode,
    nodes: new Map([['root', rootNode]])
  };
}

// Helper to find node by ID or name
export function findNode(hierarchy: Hierarchy, idOrName: string): ConceptNode | undefined {
  // First try exact ID match
  let node = hierarchy.nodes.get(idOrName);
  if (node) return node;

  // Then try name match (case-insensitive)
  for (const [, n] of hierarchy.nodes) {
    if (n.name.toLowerCase() === idOrName.toLowerCase()) {
      return n;
    }
  }
  return undefined;
}

// Execute newChild operation (differentiation)
export function executeNewChild(
  hierarchy: Hierarchy,
  params: OperationParams,
  observation: string,
  omittedMeasurements: string[]
): string {
  if (!params.parentId) throw new Error(`Missing parentId for newChild operation`);
  const parent = findNode(hierarchy, params.parentId);
  if (!parent) throw new Error(`Parent not found: ${params.parentId}`);

  const newId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const newNode: ConceptNode = {
    id: newId,
    name: params.proposedName || 'Unknown',
    genus: parent.name,
    differentia: params.proposedDifferentia || '',
    ccd: params.proposedCCD || [],
    omittedMeasurements: omittedMeasurements.map(m => ({
      dimension: m.split(' ')[0],
      range: m,
      retainedCharacteristic: `has ${m.split(' ')[0]}`
    })),
    examples: [observation],
    children: [],
    parentId: parent.id
  };
  parent.children.push(newNode);
  hierarchy.nodes.set(newId, newNode);
  return `Differentiated: "${params.proposedName}" (a ${parent.name} that ${params.proposedDifferentia})`;
}

// Execute merge operation (integration)
export function executeMerge(
  hierarchy: Hierarchy,
  params: OperationParams,
  omittedMeasurements: string[]
): string {
  if (!params.parentId) throw new Error(`Missing parentId for merge operation`);
  if (!params.childId1) throw new Error(`Missing childId1 for merge operation`);
  if (!params.childId2) throw new Error(`Missing childId2 for merge operation`);

  const parent = findNode(hierarchy, params.parentId);
  const child1 = findNode(hierarchy, params.childId1);
  const child2 = findNode(hierarchy, params.childId2);

  if (!parent) throw new Error(`Parent not found: ${params.parentId}`);
  if (!child1) throw new Error(`Child1 not found: ${params.childId1}`);
  if (!child2) throw new Error(`Child2 not found: ${params.childId2}`);

  const merged: ConceptNode = {
    id: `merged_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    name: params.mergedName || 'Merged',
    genus: parent.name,
    differentia: params.mergedDifferentia || '',
    ccd: params.mergedCCD || [],
    omittedMeasurements: [
      ...child1.omittedMeasurements,
      ...child2.omittedMeasurements,
      ...omittedMeasurements.map(m => ({
        dimension: m.split(' ')[0],
        range: m,
        retainedCharacteristic: `has ${m.split(' ')[0]}`
      }))
    ],
    examples: [...child1.examples, ...child2.examples],
    children: [...child1.children, ...child2.children],
    parentId: parent.id
  };

  // Update children's parent references
  merged.children.forEach(child => { child.parentId = merged.id; });

  // Add merged node and remove old children
  hierarchy.nodes.set(merged.id, merged);
  parent.children = parent.children.filter(c => c.id !== child1.id && c.id !== child2.id);
  parent.children.push(merged);
  hierarchy.nodes.delete(child1.id);
  hierarchy.nodes.delete(child2.id);

  return `Integrated: "${child1.name}" + "${child2.name}" → "${params.mergedName}" (omitting: ${omittedMeasurements.join(', ') || 'none'})`;
}

// Execute split operation (correction)
export function executeSplit(hierarchy: Hierarchy, params: OperationParams): string {
  if (!params.childId) throw new Error(`Missing childId for split operation`);

  const toSplit = findNode(hierarchy, params.childId);
  if (!toSplit || !toSplit.parentId) throw new Error('Invalid node for split');

  const parent = hierarchy.nodes.get(toSplit.parentId);
  if (!parent) throw new Error('Parent not found');

  const childCount = toSplit.children.length;
  toSplit.children.forEach(child => {
    child.parentId = toSplit.parentId;
    parent.children.push(child);
  });

  parent.children = parent.children.filter(c => c.id !== toSplit.id);
  hierarchy.nodes.delete(toSplit.id);
  return `Corrected: Split "${toSplit.name}" - previous integration was in error (promoted ${childCount} sub-concepts)`;
}

// Execute classify operation (subsumption)
export function executeClassify(
  hierarchy: Hierarchy,
  params: OperationParams,
  observation: string
): string {
  if (!params.conceptId) throw new Error(`Missing conceptId for classify operation`);
  const concept = findNode(hierarchy, params.conceptId);
  if (!concept) throw new Error(`Concept not found: ${params.conceptId}`);

  concept.examples.push(observation);
  return `Subsumed: new unit under "${concept.name}" (${concept.examples.length} concretes)`;
}

// Find nodes with too many children (hierarchy health check)
export function findUnhealthyNodes(hierarchy: Hierarchy): {
  nodeId: string;
  nodeName: string;
  childCount: number;
  children: string[]
}[] {
  const unhealthy: { nodeId: string; nodeName: string; childCount: number; children: string[] }[] = [];

  hierarchy.nodes.forEach((node) => {
    if (node.children.length > 6) {
      unhealthy.push({
        nodeId: node.id,
        nodeName: node.name,
        childCount: node.children.length,
        children: node.children.map(c => `${c.name} [${c.id}]`)
      });
    }
  });

  return unhealthy;
}

// Build hierarchy string for LLM prompt
export function buildHierarchyPrompt(node: ConceptNode, indent = 0): string {
  const prefix = '  '.repeat(indent);
  const definition = node.genus
    ? `A ${node.name} is a ${node.genus} that ${node.differentia}`
    : node.differentia;
  let result = `${prefix}- ${node.name} [id: ${node.id}]\n`;
  result += `${prefix}  Definition: ${definition}\n`;
  if (node.ccd.length > 0) {
    result += `${prefix}  Conceptual Common Denominator:\n`;
    node.ccd.forEach(item => {
      result += `${prefix}    - ${item}\n`;
    });
  }
  if (node.omittedMeasurements.length > 0) {
    result += `${prefix}  Omitted: [${node.omittedMeasurements.map(m => m.range).join(', ')}]\n`;
  }
  if (node.examples.length > 0) {
    result += `${prefix}  Concretes (${node.examples.length}): ${node.examples.slice(-3).join('; ')}\n`;
  }
  for (const child of node.children) {
    if (child) {
      result += buildHierarchyPrompt(child, indent + 1);
    }
  }
  return result;
}

// Display hierarchy (simple format)
export function displayHierarchy(node: ConceptNode, indent = 0): string {
  const prefix = '  '.repeat(indent);
  let result = `${prefix}${node.name} (${node.examples.length})\n`;
  for (const child of node.children) {
    if (child) {
      result += displayHierarchy(child, indent + 1);
    }
  }
  return result;
}

// Trace reduction to perception
export function traceToPerception(hierarchy: Hierarchy, conceptId: string): string {
  const concept = hierarchy.nodes.get(conceptId);
  if (!concept) return 'Concept not found';

  let result = `REDUCTION TO PERCEPTION: ${concept.name}\n\n`;

  // Build chain from root
  const chain: ConceptNode[] = [];
  let current: ConceptNode | undefined = concept;
  while (current) {
    chain.unshift(current);
    current = current.parentId ? hierarchy.nodes.get(current.parentId) : undefined;
  }

  // Show telescoped definition
  result += 'Hierarchical Definition:\n';
  chain.forEach((node, i) => {
    const indent = '  '.repeat(i);
    if (node.genus) {
      result += `${indent}→ A ${node.name} is a ${node.genus} that ${node.differentia}\n`;
    } else {
      result += `${indent}→ ${node.name}: ${node.differentia}\n`;
    }
  });

  result += '\nMeasurements Omitted at Each Level:\n';
  chain.forEach((node) => {
    if (node.omittedMeasurements.length > 0) {
      result += `  ${node.name}: ${node.omittedMeasurements.map(m => m.range).join(', ')}\n`;
    }
  });

  result += '\nPerceptual Concretes (base of reduction):\n';
  concept.examples.forEach((ex, i) => {
    result += `  ${i + 1}. ${ex}\n`;
  });

  return result;
}

// Get concept details
export function getConceptDetails(hierarchy: Hierarchy, conceptId: string): string | null {
  const concept = hierarchy.nodes.get(conceptId);
  if (!concept) return null;

  const definition = concept.genus
    ? `A ${concept.name} is a ${concept.genus} that ${concept.differentia}`
    : concept.differentia;

  let details = `${concept.name}\n${'='.repeat(concept.name.length)}\n\n`;
  details += `Definition: ${definition}\n\n`;
  if (concept.ccd.length > 0) {
    details += `Conceptual Common Denominator:\n`;
    concept.ccd.forEach(item => {
      details += `  - ${item}\n`;
    });
  }

  if (concept.omittedMeasurements.length > 0) {
    details += `\nOmitted Measurements:\n`;
    concept.omittedMeasurements.forEach(m => {
      details += `  - ${m.range}\n`;
    });
  }

  details += `\nConcretes (${concept.examples.length}):\n`;
  concept.examples.forEach((ex, i) => {
    details += `  ${i + 1}. ${ex}\n`;
  });

  if (concept.children.length > 0) {
    details += `\nSub-concepts: ${concept.children.map(c => c.name).join(', ')}\n`;
  }

  return details;
}

// Count total nodes in hierarchy
export function countNodes(hierarchy: Hierarchy): number {
  return hierarchy.nodes.size;
}

// Get all concept names (for autocomplete)
export function getAllConceptNames(hierarchy: Hierarchy): { id: string; name: string }[] {
  return Array.from(hierarchy.nodes.values())
    .filter(n => n.id !== 'root')
    .map(n => ({ id: n.id, name: n.name }));
}
