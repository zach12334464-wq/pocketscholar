interface PackLike {
  label?: string;
  topics?: Array<{
    title?: string;
    content?: string;
    fullText?: string;
    summary?: string;
  }>;
}

export interface ConceptNode {
  concept: string;
  subject: string;
  relatedConcepts: string[];
  properties: string[];
  examples: string[];
  facts: string[];
}

export interface ConceptGraph {
  nodes: Record<string, ConceptNode>;
  edges: { from: string; to: string; relationship: string }[];
}

export class ConceptGraphEngine {
  private graph: ConceptGraph = { nodes: {}, edges: [] };

  buildFromPacks(packs: PackLike[]): void {
    this.graph = { nodes: {}, edges: [] };

    const normalizedPacks = Array.isArray(packs) ? packs : [];
    const seedEntries = normalizedPacks.flatMap((pack) =>
      (pack.topics ?? [])
        .filter((topic) => typeof topic?.title === 'string' && topic.title.trim().length > 0)
        .map((topic) => ({
          title: String(topic.title).trim(),
          subject: String(pack.label ?? 'Offline Pack').trim() || 'Offline Pack',
          content: String(topic.fullText ?? topic.content ?? topic.summary ?? '').trim(),
        }))
    );

    for (const entry of seedEntries) {
      const key = entry.title.toLowerCase();
      this.graph.nodes[key] = {
        concept: entry.title,
        subject: entry.subject,
        relatedConcepts: [],
        properties: [],
        examples: [],
        facts: [],
      };
    }

    for (const entry of seedEntries) {
      this.graph.nodes[entry.title.toLowerCase()] = this.extractConceptNode(entry.title, entry.subject, entry.content);
    }

    this.buildEdges();
  }

  private extractConceptNode(title: string, subject: string, content: string): ConceptNode {
    const sentences = content.match(/[^.!?]+[.!?]+/g) || [];
    const properties = sentences
      .filter((sentence) => {
        const lower = sentence.toLowerCase();
        return lower.includes('is') || lower.includes('has') || lower.includes('are');
      })
      .slice(0, 5)
      .map((sentence) => sentence.trim());
    const examples = sentences
      .filter((sentence) => /\bfor example|such as|for instance\b/i.test(sentence))
      .slice(0, 3)
      .map((sentence) => sentence.trim());
    const facts = sentences
      .filter((sentence) => /\d+/.test(sentence) || /\bdiscovered|invented|first\b/i.test(sentence))
      .slice(0, 5)
      .map((sentence) => sentence.trim());
    const relatedConcepts = this.extractRelatedConcepts(content, title);

    return { concept: title, subject, relatedConcepts, properties, examples, facts };
  }

  private extractRelatedConcepts(content: string, title: string): string[] {
    const lowerContent = content.toLowerCase();
    const allTopics = Object.keys(this.graph.nodes);
    return allTopics
      .filter((topic) => topic !== title.toLowerCase() && lowerContent.includes(topic))
      .slice(0, 5);
  }

  private buildEdges(): void {
    this.graph.edges = [];
    for (const [key, node] of Object.entries(this.graph.nodes)) {
      for (const related of node.relatedConcepts) {
        if (this.graph.nodes[related]) {
          this.graph.edges.push({
            from: key,
            to: related,
            relationship: 'relates_to',
          });
        }
      }
    }
  }

  getEnrichedContext(topic: string): {
    directNode: ConceptNode | null;
    relatedNodes: ConceptNode[];
    connectionPaths: string[];
  } {
    const topicLower = topic.toLowerCase().trim();
    const directNode = this.graph.nodes[topicLower] || null;
    const relatedNodes: ConceptNode[] = [];

    if (directNode) {
      for (const related of directNode.relatedConcepts) {
        const node = this.graph.nodes[related];
        if (node) {
          relatedNodes.push(node);
        }
      }
    }

    const connectionPaths = this.graph.edges
      .filter((edge) => edge.from === topicLower || edge.to === topicLower)
      .map((edge) => `${edge.from} -> ${edge.to}`)
      .slice(0, 5);

    return { directNode, relatedNodes, connectionPaths };
  }

  suggestRelatedTopics(topic: string): string[] {
    const context = this.getEnrichedContext(topic);
    return context.relatedNodes.map((node) => node.concept).slice(0, 3);
  }

  getPropertyFacts(topic: string): string[] {
    const node = this.graph.nodes[topic.toLowerCase().trim()];
    if (!node) return [];
    return [...node.properties, ...node.facts].slice(0, 5);
  }

  getExamples(topic: string): string[] {
    const node = this.graph.nodes[topic.toLowerCase().trim()];
    if (!node) return [];
    return node.examples;
  }
}

export const conceptGraph = new ConceptGraphEngine();
