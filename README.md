# Randian Concept Formation Engine

A CLI tool that builds a knowledge graph by forming concepts the way Ayn Rand described in *Introduction to Objectivist Epistemology*. Feed it observations, and watch it organize them into a hierarchical structure of concepts—each with proper definitions, essential characteristics, and a clear chain back to perception.

## What This Does

Instead of just clustering data statistically, this app forms concepts *objectively*:

- **Isolates essential characteristics** that distinguish one concept from another
- **Omits measurements** (specific sizes, colors, locations) while retaining what matters
- **Builds genus-differentia definitions** ("A dog is an animal that...")
- **Creates a hierarchy** where every concept can be traced back to perceptual concretes

Think of it as teaching a machine to think conceptually rather than just pattern-match.

## Getting Started

### Prerequisites

- Node.js 22.13.0 or higher
- An Anthropic API key

### Installation

```bash
npm install
```

### Configuration

Create a `.env` file with your API key:

```
ANTHROPIC_API_KEY=your-key-here
```

### Run the App

```bash
npm start
```

## How to Use It

When you start the app, you'll see a menu:

```
Randian Concept Formation Engine (1 concepts)

[1] Add perceptual concrete
[2] View hierarchy
[3] Inspect concept
[4] Trace to perception
[5] Decision history
[6] Stats
[q] Quit  [ESC] Back
```

### Adding Observations

Press `1` and describe something you observed:

```
> A small red apple from the grocery store
```

The engine will analyze it and decide how to incorporate it into the knowledge graph. You'll see:

- **What it did**: Created a new concept, classified under existing one, merged concepts, etc.
- **Scores**: How well the decision serves measurement-omission, essential preservation, and unit-economy
- **What was omitted**: Specific measurements like "small size" or "red color"
- **Reasoning**: Why it made this decision

### Viewing the Hierarchy

Press `2` to see your concept tree:

```
Entity (0)
  Fruit (3)
    Apple (2)
    Citrus (1)
  Animal (2)
```

Numbers show how many concrete observations each concept contains.

### Inspecting a Concept

Press `3` and enter a concept name to see its full details:

```
Apple
=====

Definition: A Apple is a Fruit that has a core with seeds and thin edible skin

CCD: [existent, material, organic, seed-bearing, core-structure]

Omitted Measurements:
  - specific size (small to large)
  - specific color (red, green, yellow)
  - specific origin (grocery, orchard, tree)

Concretes (2):
  1. A small red apple from the grocery store
  2. A large green apple from the orchard
```

### Tracing to Perception

Press `4` to see how a concept reduces all the way back to direct observation:

```
REDUCTION TO PERCEPTION: Apple

Hierarchical Definition:
→ Entity: that which exists
  → Fruit: A Fruit is an Entity that is a seed-bearing structure from a plant
    → Apple: A Apple is a Fruit that has a core with seeds and thin edible skin

Measurements Omitted at Each Level:
  Fruit: specific size, specific color, specific plant type
  Apple: specific size (small to large), specific color (red, green, yellow)

Perceptual Concretes (base of reduction):
  1. A small red apple from the grocery store
  2. A large green apple from the orchard
```

This shows the "telescoped" chain of definitions that Rand described—each level built on the one below it, ultimately grounded in perception.

### Decision History

Press `5` to see recent decisions and understand how the graph evolved:

```
[NEWCHILD] Differentiated: "Animal" (a Entity that is a living organism capable of self-movement)
  Omitted: specific size, specific species, specific coloring
  "A golden retriever playing in the park"

[CLASSIFY] Subsumed: new unit under "Fruit" (3 concretes)
  "A yellow banana from the kitchen"
```

## What You Get Out of It

### A Living Ontology

As you feed it observations, you build up a personal knowledge graph that organizes concepts the way a rational mind would—not by arbitrary categories but by essential characteristics.

### Definitions That Mean Something

Every concept has a real definition in genus-differentia form. "A chair is a piece of furniture designed for one person to sit on" tells you what it *is*, not just what bin to put it in.

### Transparency

You can always trace any concept back to the observations that formed it. No black boxes—just a clear chain from abstraction to perception.

### Measurement-Omission in Action

See exactly what the system considers "inessential" (mere measurements) versus what it keeps as essential. This is Rand's key insight: concepts work by dropping specific measurements while retaining the *kind* of characteristic.

## The Four Operations

The engine uses four operations inspired by COBWEB clustering, reinterpreted through Objectivist epistemology:

| Operation | Randian Term | When Used |
|-----------|--------------|-----------|
| newChild | Differentiation | Observation differs in *kind* from existing concepts |
| classify | Subsumption | Observation is another unit of an existing concept |
| merge | Integration | Two concepts differ only in *measurement*, not kind |
| split | Correction | Previous integration was wrong—they differ in kind |

## Persistence

Your knowledge graph is saved to `knowledge-graph.json` and persists between sessions. Keep adding observations over time to build up a richer conceptual structure.

## Tips for Good Observations

- **Be concrete**: Describe what you actually perceive, not abstractions
- **Include details**: Size, color, texture, location, behavior—these become the measurements to omit
- **Vary your inputs**: Similar things help form concepts; different things help differentiate them

Examples:
- "A rusted red pickup truck parked on the street"
- "A small gray squirrel eating an acorn in the oak tree"
- "A hardcover book with yellowed pages on the shelf"

## Background

This app implements ideas from:

- **Ayn Rand's** *Introduction to Objectivist Epistemology* (concept formation via measurement-omission)
- **COBWEB/CLASSIT** algorithms (incremental concept clustering from AI research)
- **Lucas Bechberger's** work on conceptual spaces

The insight: LLMs can serve as the "category utility scorer" that COBWEB needs, but guided by Rand's objective criteria rather than purely statistical measures.

## License

ISC
