// Core data types for Randian Concept Formation Engine

export interface OmittedMeasurement {
  dimension: string;      // e.g., 'size', 'color', 'tameness'
  range: string;          // e.g., 'tiny to large', 'red to green'
  retainedCharacteristic: string;  // what's kept: 'has size', 'has color'
}

export interface ConceptNode {
  id: string;
  name: string;
  // Genus-differentia definition: "A [name] is a [genus] that [differentia]"
  genus: string;          // parent concept name
  differentia: string;    // essential characteristic(s) distinguishing from siblings
  ccd: string[];          // Conceptual Common Denominator - retained characteristics
  omittedMeasurements: OmittedMeasurement[];  // what measurements were dropped
  examples: string[];     // perceptual concretes
  children: ConceptNode[];
  parentId?: string;
}

export interface Decision {
  timestamp: string;
  observation: string;
  operation: string;
  reasoning: string;
  scores: {
    measurementOmission: number;
    essentialPreservation: number;
    hierarchicalCompression: number;
  };
  omittedMeasurements?: string[];  // what was omitted in this operation
  result: string;
}

export interface UsageStats {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCost: number;  // in USD
  callCount: number;
}

export interface StorageData {
  rootId: string;
  nodes: [string, any][];
  decisions: Decision[];
  usage?: UsageStats;
}

export interface Hierarchy {
  root: ConceptNode;
  nodes: Map<string, ConceptNode>;
}

export interface BatchResult {
  total: number;
  processed: number;
  newConcepts: string[];
  classified: number;
  merged: number;
  errors: string[];
}

// Pre-merge parameters
export interface PreMergeParams {
  parentId: string;
  childId1: string;
  childId2: string;
  mergedName: string;
  mergedDifferentia: string;
  mergedCCD: string[];
}

// Operation parameters
export interface OperationParams {
  parentId?: string;
  observation?: string;
  proposedName?: string;
  proposedGenus?: string;
  proposedDifferentia?: string;
  proposedCCD?: string[];
  childId1?: string;
  childId2?: string;
  mergedName?: string;
  mergedGenus?: string;
  mergedDifferentia?: string;
  mergedCCD?: string[];
  childId?: string;
  conceptId?: string;
}

export interface DecisionOutput {
  reasoning: string;
  scores: {
    measurementOmission: number;
    essentialPreservation: number;
    hierarchicalCompression: number;
  };
  omittedMeasurements: string[];
  preMerges: PreMergeParams[];
  operation: 'newChild' | 'merge' | 'split' | 'classify';
  params: OperationParams;
}

export interface ExtractionOutput {
  observations: string[];
  documentType: string;
}

// File browser types
export interface FileItem {
  label: string;
  value: string;
  isDirectory: boolean;
}
