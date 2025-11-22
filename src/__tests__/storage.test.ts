import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import {
  serializeForStorage,
  deserializeFromStorage,
  loadData,
  saveData,
  calculateCost,
  trackUsage,
  formatCost
} from '../storage.js';
import { createInitialHierarchy, executeNewChild, executeMerge } from '../hierarchy.js';
import { Hierarchy, Decision, UsageStats, StorageData } from '../types.js';

describe('Storage Operations', () => {
  const testStoragePath = path.join(process.cwd(), 'test-knowledge-graph.json');

  afterEach(() => {
    // Clean up test file
    if (fs.existsSync(testStoragePath)) {
      fs.unlinkSync(testStoragePath);
    }
  });

  describe('calculateCost', () => {
    it('should calculate cost correctly', () => {
      // 1000 input tokens at $3/million = $0.003
      // 1000 output tokens at $15/million = $0.015
      const cost = calculateCost(1000, 1000);
      expect(cost).toBeCloseTo(0.018, 6);
    });

    it('should handle zero tokens', () => {
      const cost = calculateCost(0, 0);
      expect(cost).toBe(0);
    });

    it('should handle large token counts', () => {
      const cost = calculateCost(1000000, 1000000);
      expect(cost).toBeCloseTo(18, 1); // $3 + $15
    });
  });

  describe('formatCost', () => {
    it('should format small costs in cents', () => {
      const formatted = formatCost(0.005);
      expect(formatted).toContain('¢');
    });

    it('should format larger costs in dollars', () => {
      const formatted = formatCost(1.2345);
      expect(formatted).toBe('$1.2345');
    });
  });

  describe('trackUsage', () => {
    it('should track usage from response with promptTokens', () => {
      const usage: UsageStats = {
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalCost: 0,
        callCount: 0
      };

      const response = {
        usage: {
          promptTokens: 100,
          completionTokens: 50
        }
      };

      trackUsage(response, usage);

      expect(usage.totalInputTokens).toBe(100);
      expect(usage.totalOutputTokens).toBe(50);
      expect(usage.callCount).toBe(1);
      expect(usage.totalCost).toBeGreaterThan(0);
    });

    it('should track usage from response with snake_case tokens', () => {
      const usage: UsageStats = {
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalCost: 0,
        callCount: 0
      };

      const response = {
        usage: {
          prompt_tokens: 200,
          completion_tokens: 100
        }
      };

      trackUsage(response, usage);

      expect(usage.totalInputTokens).toBe(200);
      expect(usage.totalOutputTokens).toBe(100);
    });

    it('should accumulate usage across multiple calls', () => {
      const usage: UsageStats = {
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalCost: 0,
        callCount: 0
      };

      trackUsage({ usage: { promptTokens: 100, completionTokens: 50 } }, usage);
      trackUsage({ usage: { promptTokens: 200, completionTokens: 100 } }, usage);

      expect(usage.totalInputTokens).toBe(300);
      expect(usage.totalOutputTokens).toBe(150);
      expect(usage.callCount).toBe(2);
    });

    it('should handle response without usage', () => {
      const usage: UsageStats = {
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalCost: 0,
        callCount: 0
      };

      trackUsage({}, usage);

      expect(usage.totalInputTokens).toBe(0);
      expect(usage.callCount).toBe(0);
    });
  });

  describe('serializeForStorage', () => {
    it('should serialize hierarchy to storage format', () => {
      const hierarchy = createInitialHierarchy();
      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Object', proposedDifferentia: 'exists' },
        'thing',
        []
      );

      const decisions: Decision[] = [];
      const usage: UsageStats = {
        totalInputTokens: 100,
        totalOutputTokens: 50,
        totalCost: 0.001,
        callCount: 1
      };

      const serialized = serializeForStorage(hierarchy, decisions, usage);

      expect(serialized.rootId).toBe('root');
      expect(serialized.nodes.length).toBe(2);
      expect(serialized.usage).toEqual(usage);
    });

    it('should convert children to IDs', () => {
      const hierarchy = createInitialHierarchy();
      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Object', proposedDifferentia: 'exists' },
        'thing',
        []
      );

      const serialized = serializeForStorage(hierarchy, [], {
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalCost: 0,
        callCount: 0
      });

      // Find root node in serialized data
      const rootData = serialized.nodes.find(([id]) => id === 'root');
      expect(rootData).toBeDefined();
      expect(rootData![1].children.length).toBe(1);
      expect(typeof rootData![1].children[0]).toBe('string'); // Should be ID, not object
    });
  });

  describe('deserializeFromStorage', () => {
    it('should deserialize storage format to hierarchy', () => {
      const hierarchy = createInitialHierarchy();
      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Object', proposedDifferentia: 'exists' },
        'thing',
        []
      );

      const decisions: Decision[] = [{
        timestamp: '2024-01-01T00:00:00Z',
        observation: 'thing',
        operation: 'newChild',
        reasoning: 'test',
        scores: { measurementOmission: 5, essentialPreservation: 5, hierarchicalCompression: 5 },
        result: 'created'
      }];
      const usage: UsageStats = {
        totalInputTokens: 100,
        totalOutputTokens: 50,
        totalCost: 0.001,
        callCount: 1
      };

      const serialized = serializeForStorage(hierarchy, decisions, usage);
      const deserialized = deserializeFromStorage(serialized);

      expect(deserialized.hierarchy.root.name).toBe('Entity');
      expect(deserialized.hierarchy.root.children.length).toBe(1);
      expect(deserialized.hierarchy.root.children[0].name).toBe('Object');
      expect(deserialized.decisions.length).toBe(1);
      expect(deserialized.usage).toEqual(usage);
    });

    it('should filter out invalid children references', () => {
      // Create storage data with invalid child reference
      const storageData: StorageData = {
        rootId: 'root',
        nodes: [
          ['root', {
            id: 'root',
            name: 'Entity',
            genus: '',
            differentia: 'exists',
            ccd: [],
            omittedMeasurements: [],
            examples: [],
            children: ['valid_child', 'invalid_child'] // invalid_child doesn't exist
          }],
          ['valid_child', {
            id: 'valid_child',
            name: 'Valid',
            genus: 'Entity',
            differentia: 'is valid',
            ccd: [],
            omittedMeasurements: [],
            examples: [],
            children: []
          }]
        ],
        decisions: [],
        usage: { totalInputTokens: 0, totalOutputTokens: 0, totalCost: 0, callCount: 0 }
      };

      const deserialized = deserializeFromStorage(storageData);

      // Should only have the valid child
      expect(deserialized.hierarchy.root.children.length).toBe(1);
      expect(deserialized.hierarchy.root.children[0].name).toBe('Valid');
    });

    it('should handle missing usage gracefully', () => {
      const storageData: StorageData = {
        rootId: 'root',
        nodes: [
          ['root', {
            id: 'root',
            name: 'Entity',
            genus: '',
            differentia: 'exists',
            ccd: [],
            omittedMeasurements: [],
            examples: [],
            children: []
          }]
        ],
        decisions: []
      };

      const deserialized = deserializeFromStorage(storageData);

      expect(deserialized.usage.totalInputTokens).toBe(0);
      expect(deserialized.usage.callCount).toBe(0);
    });
  });

  describe('saveData and loadData', () => {
    it('should save and load data correctly', () => {
      const hierarchy = createInitialHierarchy();
      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Object', proposedDifferentia: 'exists' },
        'thing',
        []
      );

      const decisions: Decision[] = [];
      const usage: UsageStats = {
        totalInputTokens: 100,
        totalOutputTokens: 50,
        totalCost: 0.001,
        callCount: 1
      };

      // Save
      saveData(hierarchy, decisions, usage, testStoragePath);
      expect(fs.existsSync(testStoragePath)).toBe(true);

      // Load
      const loaded = loadData(testStoragePath);
      expect(loaded.hierarchy.root.name).toBe('Entity');
      expect(loaded.hierarchy.root.children.length).toBe(1);
      expect(loaded.hierarchy.root.children[0].name).toBe('Object');
      expect(loaded.usage.totalInputTokens).toBe(100);
    });

    it('should create initial hierarchy if file does not exist', () => {
      const loaded = loadData('/nonexistent/path/file.json');

      expect(loaded.hierarchy.root.name).toBe('Entity');
      expect(loaded.hierarchy.nodes.size).toBe(1);
      expect(loaded.decisions).toEqual([]);
      expect(loaded.usage.callCount).toBe(0);
    });

    it('should preserve complex hierarchy through save/load', () => {
      const hierarchy = createInitialHierarchy();

      // Create a more complex hierarchy
      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Calf Stretch', proposedDifferentia: 'stretches calf' },
        'wall calf stretch',
        []
      );
      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Quad Stretch', proposedDifferentia: 'stretches quad' },
        'standing quad stretch',
        []
      );

      // Merge them
      const child1 = hierarchy.root.children[0];
      const child2 = hierarchy.root.children[1];
      executeMerge(
        hierarchy,
        {
          parentId: 'root',
          childId1: child1.id,
          childId2: child2.id,
          mergedName: 'Leg Stretch',
          mergedDifferentia: 'stretches legs',
          mergedCCD: ['leg', 'stretch']
        },
        ['specific muscle']
      );

      const usage: UsageStats = {
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalCost: 0,
        callCount: 0
      };

      // Save and load
      saveData(hierarchy, [], usage, testStoragePath);
      const loaded = loadData(testStoragePath);

      // Verify structure preserved
      expect(loaded.hierarchy.root.children.length).toBe(1);
      expect(loaded.hierarchy.root.children[0].name).toBe('Leg Stretch');
      expect(loaded.hierarchy.root.children[0].examples).toContain('wall calf stretch');
      expect(loaded.hierarchy.root.children[0].examples).toContain('standing quad stretch');
    });
  });
});
