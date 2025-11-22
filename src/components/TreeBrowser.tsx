import React, { useState, useEffect } from 'react';
import { Box, Text, useInput } from 'ink';

// Types
interface OmittedMeasurement {
  dimension: string;
  range: string;
  retainedCharacteristic: string;
}

interface ConceptNode {
  id: string;
  name: string;
  genus: string;
  differentia: string;
  ccd: string[];
  omittedMeasurements: OmittedMeasurement[];
  examples: string[];
  children: ConceptNode[];
  parentId?: string;
}

interface TreeNode {
  id: string;
  name: string;
  depth: number;
  hasChildren: boolean;
  isExpanded: boolean;
  concept: ConceptNode;
}

interface TreeBrowserProps {
  root: ConceptNode;
  onExit: () => void;
}

// Flatten tree for navigation
function flattenTree(
  node: ConceptNode,
  depth: number,
  expanded: Set<string>
): TreeNode[] {
  const nodes: TreeNode[] = [];

  nodes.push({
    id: node.id,
    name: node.name,
    depth,
    hasChildren: node.children.length > 0,
    isExpanded: expanded.has(node.id),
    concept: node
  });

  if (expanded.has(node.id)) {
    for (const child of node.children) {
      nodes.push(...flattenTree(child, depth + 1, expanded));
    }
  }

  return nodes;
}

export function TreeBrowser({ root, onExit }: TreeBrowserProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['root']));
  const [treeNodes, setTreeNodes] = useState<TreeNode[]>([]);
  const [cursorIndex, setCursorIndex] = useState(0);
  const [selectedNode, setSelectedNode] = useState<ConceptNode | null>(null);

  // Initialize tree
  useEffect(() => {
    setTreeNodes(flattenTree(root, 0, expanded));
  }, [root]);

  useInput((inputKey, key) => {
    if (key.escape) {
      onExit();
      return;
    }

    if (key.upArrow) {
      setCursorIndex(Math.max(0, cursorIndex - 1));
      setSelectedNode(null);
    } else if (key.downArrow) {
      setCursorIndex(Math.min(treeNodes.length - 1, cursorIndex + 1));
      setSelectedNode(null);
    } else if (key.rightArrow) {
      // Expand current node
      const node = treeNodes[cursorIndex];
      if (node && node.hasChildren && !node.isExpanded) {
        const newExpanded = new Set(expanded);
        newExpanded.add(node.id);
        setExpanded(newExpanded);
        setTreeNodes(flattenTree(root, 0, newExpanded));
      }
    } else if (key.leftArrow) {
      // Collapse current node
      const node = treeNodes[cursorIndex];
      if (node && node.isExpanded) {
        const newExpanded = new Set(expanded);
        newExpanded.delete(node.id);
        setExpanded(newExpanded);
        const newNodes = flattenTree(root, 0, newExpanded);
        setTreeNodes(newNodes);
        setCursorIndex(Math.min(cursorIndex, newNodes.length - 1));
      }
    } else if (key.return) {
      // Toggle details view
      const node = treeNodes[cursorIndex];
      if (node) {
        setSelectedNode(selectedNode?.id === node.id ? null : node.concept);
      }
    }
  });

  return (
    <Box flexDirection="column">
      <Text color="gray">↑↓ Navigate  →← Expand/Collapse  Enter: Details  ESC: Back</Text>
      <Box marginTop={1} flexDirection="column">
        {treeNodes.map((node, index) => {
          const indent = '  '.repeat(node.depth);
          const isSelected = index === cursorIndex;
          const exampleCount = node.concept.examples.length;
          const childCount = node.concept.children.length;

          // More visible expand/collapse indicators
          let icon: string;
          let iconColor: string;
          if (node.hasChildren) {
            if (node.isExpanded) {
              icon = '· [-]';
              iconColor = 'yellow';
            } else {
              icon = `· [+${childCount}]`;
              iconColor = 'green';
            }
          } else {
            icon = '·';
            iconColor = 'gray';
          }

          // Format example count
          const concreteLabel = exampleCount === 1 ? 'concrete' : 'concretes';

          return (
            <Box key={node.id}>
              <Text color={iconColor}>{indent}{icon}</Text>
              <Text
                color={isSelected ? 'cyan' : 'white'}
                bold={isSelected}
              >
                {' '}{node.name}
              </Text>
              <Text color="gray"> ({exampleCount} {concreteLabel})</Text>
            </Box>
          );
        })}
      </Box>

      {selectedNode && (
        <Box marginTop={1} flexDirection="column" borderStyle="single" paddingX={1}>
          <Text bold color="yellow">{selectedNode.name}</Text>
          {selectedNode.genus && (
            <Text color="white">
              A {selectedNode.name} is a {selectedNode.genus} that {selectedNode.differentia}
            </Text>
          )}
          {!selectedNode.genus && selectedNode.differentia && (
            <Text color="white">{selectedNode.differentia}</Text>
          )}
          {selectedNode.ccd.length > 0 && (
            <Box flexDirection="column">
              <Text color="gray">Conceptual Common Denominator:</Text>
              {selectedNode.ccd.map((item, i) => (
                <Text key={i} color="gray">  - {item}</Text>
              ))}
            </Box>
          )}

          {selectedNode.omittedMeasurements.length > 0 && (
            <Box flexDirection="column" marginTop={1}>
              <Text color="gray">Omitted:</Text>
              {selectedNode.omittedMeasurements.map((m, i) => (
                <Text key={i} color="gray">  • {m.range}</Text>
              ))}
            </Box>
          )}

          {selectedNode.examples.length > 0 && (
            <Box flexDirection="column" marginTop={1}>
              <Text color="gray">Concretes ({selectedNode.examples.length}):</Text>
              {selectedNode.examples.map((ex, i) => (
                <Text key={i} color="white">  {i + 1}. {ex}</Text>
              ))}
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
}
