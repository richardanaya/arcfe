import { describe, it, expect, beforeEach } from 'vitest';
import {
  createInitialHierarchy,
  findNode,
  executeNewChild,
  executeMerge,
  executeSplit,
  executeClassify,
  findUnhealthyNodes,
  buildHierarchyPrompt,
  countNodes,
  getAllConceptNames,
  getConceptDetails,
  traceToPerception
} from '../hierarchy.js';
import { Hierarchy } from '../types.js';

describe('Hierarchy Operations', () => {
  let hierarchy: Hierarchy;

  beforeEach(() => {
    hierarchy = createInitialHierarchy();
  });

  describe('createInitialHierarchy', () => {
    it('should create a hierarchy with Entity root', () => {
      expect(hierarchy.root).toBeDefined();
      expect(hierarchy.root.name).toBe('Entity');
      expect(hierarchy.root.id).toBe('root');
      expect(hierarchy.nodes.size).toBe(1);
    });

    it('should have correct root properties', () => {
      expect(hierarchy.root.genus).toBe('');
      expect(hierarchy.root.differentia).toBe('that which exists');
      expect(hierarchy.root.ccd).toEqual(['existent']);
      expect(hierarchy.root.children).toEqual([]);
      expect(hierarchy.root.examples).toEqual([]);
    });
  });

  describe('findNode', () => {
    it('should find node by ID', () => {
      const node = findNode(hierarchy, 'root');
      expect(node).toBeDefined();
      expect(node?.name).toBe('Entity');
    });

    it('should find node by name (case-insensitive)', () => {
      const node = findNode(hierarchy, 'entity');
      expect(node).toBeDefined();
      expect(node?.id).toBe('root');
    });

    it('should return undefined for non-existent node', () => {
      const node = findNode(hierarchy, 'nonexistent');
      expect(node).toBeUndefined();
    });
  });

  describe('executeNewChild', () => {
    it('should create a new child concept', () => {
      const result = executeNewChild(
        hierarchy,
        {
          parentId: 'root',
          proposedName: 'Physical Object',
          proposedDifferentia: 'can be touched',
          proposedCCD: ['material', 'spatial']
        },
        'A red apple on a table',
        ['specific color (red)', 'specific location (table)']
      );

      expect(result).toContain('Differentiated');
      expect(result).toContain('Physical Object');
      expect(hierarchy.nodes.size).toBe(2);
      expect(hierarchy.root.children.length).toBe(1);
      expect(hierarchy.root.children[0].name).toBe('Physical Object');
    });

    it('should set correct genus and differentia', () => {
      executeNewChild(
        hierarchy,
        {
          parentId: 'root',
          proposedName: 'Physical Object',
          proposedDifferentia: 'can be touched',
          proposedCCD: ['material']
        },
        'A ball',
        []
      );

      const child = hierarchy.root.children[0];
      expect(child.genus).toBe('Entity');
      expect(child.differentia).toBe('can be touched');
    });

    it('should add observation as example', () => {
      executeNewChild(
        hierarchy,
        {
          parentId: 'root',
          proposedName: 'Physical Object',
          proposedDifferentia: 'has mass',
          proposedCCD: []
        },
        'A wooden table',
        []
      );

      const child = hierarchy.root.children[0];
      expect(child.examples).toContain('A wooden table');
    });

    it('should throw error for missing parentId', () => {
      expect(() => {
        executeNewChild(hierarchy, {}, 'observation', []);
      }).toThrow('Missing parentId');
    });

    it('should throw error for non-existent parent', () => {
      expect(() => {
        executeNewChild(
          hierarchy,
          { parentId: 'nonexistent' },
          'observation',
          []
        );
      }).toThrow('Parent not found');
    });

    it('should find parent by name', () => {
      // First create a child
      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Object', proposedDifferentia: 'exists' },
        'thing',
        []
      );

      // Then create grandchild using parent name instead of ID
      executeNewChild(
        hierarchy,
        { parentId: 'Object', proposedName: 'Ball', proposedDifferentia: 'round' },
        'a ball',
        []
      );

      expect(hierarchy.nodes.size).toBe(3);
      const object = findNode(hierarchy, 'Object');
      expect(object?.children.length).toBe(1);
      expect(object?.children[0].name).toBe('Ball');
    });
  });

  describe('executeMerge', () => {
    beforeEach(() => {
      // Create two children to merge
      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Calf Stretch', proposedDifferentia: 'stretches calf' },
        'Wall calf stretch',
        []
      );
      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Quad Stretch', proposedDifferentia: 'stretches quad' },
        'Standing quad stretch',
        []
      );
    });

    it('should merge two siblings into new concept', () => {
      const child1 = hierarchy.root.children[0];
      const child2 = hierarchy.root.children[1];

      const result = executeMerge(
        hierarchy,
        {
          parentId: 'root',
          childId1: child1.id,
          childId2: child2.id,
          mergedName: 'Leg Stretch',
          mergedDifferentia: 'stretches leg muscles',
          mergedCCD: ['leg', 'stretch']
        },
        ['specific muscle']
      );

      expect(result).toContain('Integrated');
      expect(result).toContain('Leg Stretch');
      expect(hierarchy.root.children.length).toBe(1);
      expect(hierarchy.root.children[0].name).toBe('Leg Stretch');
    });

    it('should combine examples from both children', () => {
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
          mergedCCD: []
        },
        []
      );

      const merged = hierarchy.root.children[0];
      expect(merged.examples).toContain('Wall calf stretch');
      expect(merged.examples).toContain('Standing quad stretch');
    });

    it('should delete original children from hierarchy', () => {
      const child1 = hierarchy.root.children[0];
      const child2 = hierarchy.root.children[1];
      const id1 = child1.id;
      const id2 = child2.id;

      executeMerge(
        hierarchy,
        {
          parentId: 'root',
          childId1: id1,
          childId2: id2,
          mergedName: 'Leg Stretch',
          mergedDifferentia: 'stretches legs',
          mergedCCD: []
        },
        []
      );

      expect(hierarchy.nodes.has(id1)).toBe(false);
      expect(hierarchy.nodes.has(id2)).toBe(false);
    });

    it('should throw error for missing params', () => {
      expect(() => {
        executeMerge(hierarchy, {}, []);
      }).toThrow('Missing parentId');

      expect(() => {
        executeMerge(hierarchy, { parentId: 'root' }, []);
      }).toThrow('Missing childId1');
    });

    it('should find children by name', () => {
      const result = executeMerge(
        hierarchy,
        {
          parentId: 'Entity',
          childId1: 'Calf Stretch',
          childId2: 'Quad Stretch',
          mergedName: 'Leg Stretch',
          mergedDifferentia: 'stretches legs',
          mergedCCD: []
        },
        []
      );

      expect(result).toContain('Leg Stretch');
      expect(hierarchy.root.children.length).toBe(1);
    });
  });

  describe('executeSplit', () => {
    beforeEach(() => {
      // Create a parent with children
      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Exercise', proposedDifferentia: 'physical activity' },
        'exercise',
        []
      );

      const exercise = hierarchy.root.children[0];

      executeNewChild(
        hierarchy,
        { parentId: exercise.id, proposedName: 'Stretch', proposedDifferentia: 'extends muscles' },
        'stretch',
        []
      );
      executeNewChild(
        hierarchy,
        { parentId: exercise.id, proposedName: 'Cardio', proposedDifferentia: 'raises heart rate' },
        'cardio',
        []
      );
    });

    it('should split a concept and promote its children', () => {
      const exercise = hierarchy.root.children[0];

      const result = executeSplit(hierarchy, { childId: exercise.id });

      expect(result).toContain('Split');
      expect(result).toContain('promoted 2 sub-concepts');
      expect(hierarchy.root.children.length).toBe(2);
      expect(hierarchy.root.children.map(c => c.name).sort()).toEqual(['Cardio', 'Stretch']);
    });

    it('should delete the split concept', () => {
      const exercise = hierarchy.root.children[0];
      const exerciseId = exercise.id;

      executeSplit(hierarchy, { childId: exerciseId });

      expect(hierarchy.nodes.has(exerciseId)).toBe(false);
    });

    it('should throw error for missing childId', () => {
      expect(() => {
        executeSplit(hierarchy, {});
      }).toThrow('Missing childId');
    });
  });

  describe('executeClassify', () => {
    beforeEach(() => {
      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Physical Object', proposedDifferentia: 'has mass' },
        'A table',
        []
      );
    });

    it('should add observation to existing concept', () => {
      const concept = hierarchy.root.children[0];

      const result = executeClassify(
        hierarchy,
        { conceptId: concept.id },
        'A chair'
      );

      expect(result).toContain('Subsumed');
      expect(result).toContain('Physical Object');
      expect(concept.examples).toContain('A table');
      expect(concept.examples).toContain('A chair');
      expect(concept.examples.length).toBe(2);
    });

    it('should find concept by name', () => {
      const result = executeClassify(
        hierarchy,
        { conceptId: 'Physical Object' },
        'A book'
      );

      expect(result).toContain('Subsumed');
      const concept = findNode(hierarchy, 'Physical Object');
      expect(concept?.examples).toContain('A book');
    });

    it('should throw error for missing conceptId', () => {
      expect(() => {
        executeClassify(hierarchy, {}, 'observation');
      }).toThrow('Missing conceptId');
    });

    it('should throw error for non-existent concept', () => {
      expect(() => {
        executeClassify(hierarchy, { conceptId: 'nonexistent' }, 'observation');
      }).toThrow('Concept not found');
    });
  });

  describe('findUnhealthyNodes', () => {
    it('should return empty array for healthy hierarchy', () => {
      const unhealthy = findUnhealthyNodes(hierarchy);
      expect(unhealthy).toEqual([]);
    });

    it('should find nodes with too many children', () => {
      // Create 8 children
      for (let i = 0; i < 8; i++) {
        executeNewChild(
          hierarchy,
          { parentId: 'root', proposedName: `Child${i}`, proposedDifferentia: `is ${i}` },
          `example ${i}`,
          []
        );
      }

      const unhealthy = findUnhealthyNodes(hierarchy);
      expect(unhealthy.length).toBe(1);
      expect(unhealthy[0].nodeName).toBe('Entity');
      expect(unhealthy[0].childCount).toBe(8);
    });

    it('should find multiple unhealthy nodes', () => {
      // Create unhealthy root
      for (let i = 0; i < 7; i++) {
        executeNewChild(
          hierarchy,
          { parentId: 'root', proposedName: `Parent${i}`, proposedDifferentia: `is ${i}` },
          `example ${i}`,
          []
        );
      }

      // Create unhealthy child
      const parent0 = hierarchy.root.children[0];
      for (let i = 0; i < 7; i++) {
        executeNewChild(
          hierarchy,
          { parentId: parent0.id, proposedName: `Child${i}`, proposedDifferentia: `is ${i}` },
          `example ${i}`,
          []
        );
      }

      const unhealthy = findUnhealthyNodes(hierarchy);
      expect(unhealthy.length).toBe(2);
    });
  });

  describe('countNodes', () => {
    it('should count nodes correctly', () => {
      expect(countNodes(hierarchy)).toBe(1);

      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Object', proposedDifferentia: 'exists' },
        'thing',
        []
      );

      expect(countNodes(hierarchy)).toBe(2);
    });
  });

  describe('getAllConceptNames', () => {
    it('should return all concepts except root', () => {
      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Object', proposedDifferentia: 'exists' },
        'thing',
        []
      );
      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Action', proposedDifferentia: 'is done' },
        'running',
        []
      );

      const names = getAllConceptNames(hierarchy);
      expect(names.length).toBe(2);
      expect(names.map(n => n.name).sort()).toEqual(['Action', 'Object']);
    });
  });

  describe('buildHierarchyPrompt', () => {
    it('should build prompt string', () => {
      executeNewChild(
        hierarchy,
        {
          parentId: 'root',
          proposedName: 'Object',
          proposedDifferentia: 'exists',
          proposedCCD: ['existent']
        },
        'a thing',
        []
      );

      const prompt = buildHierarchyPrompt(hierarchy.root);
      expect(prompt).toContain('Entity');
      expect(prompt).toContain('Object');
      expect(prompt).toContain('[id:');
    });
  });

  describe('getConceptDetails', () => {
    it('should return formatted details', () => {
      executeNewChild(
        hierarchy,
        {
          parentId: 'root',
          proposedName: 'Physical Object',
          proposedDifferentia: 'has mass',
          proposedCCD: ['material']
        },
        'A table',
        ['specific shape']
      );

      const child = hierarchy.root.children[0];
      const details = getConceptDetails(hierarchy, child.id);

      expect(details).toContain('Physical Object');
      expect(details).toContain('has mass');
      expect(details).toContain('A table');
    });

    it('should return null for non-existent concept', () => {
      const details = getConceptDetails(hierarchy, 'nonexistent');
      expect(details).toBeNull();
    });
  });

  describe('traceToPerception', () => {
    it('should trace concept back to root', () => {
      executeNewChild(
        hierarchy,
        { parentId: 'root', proposedName: 'Object', proposedDifferentia: 'exists' },
        'thing',
        []
      );

      const child = hierarchy.root.children[0];
      executeNewChild(
        hierarchy,
        { parentId: child.id, proposedName: 'Ball', proposedDifferentia: 'is round' },
        'a ball',
        []
      );

      const grandchild = child.children[0];
      const trace = traceToPerception(hierarchy, grandchild.id);

      expect(trace).toContain('REDUCTION TO PERCEPTION');
      expect(trace).toContain('Entity');
      expect(trace).toContain('Object');
      expect(trace).toContain('Ball');
      expect(trace).toContain('a ball');
    });
  });
});
