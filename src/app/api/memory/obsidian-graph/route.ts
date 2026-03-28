import { NextRequest, NextResponse } from 'next/server'
import { config } from '@/lib/config'
import { requireRole } from '@/lib/auth'
import { readLimiter } from '@/lib/rate-limit'
import { buildLinkGraph } from '@/lib/memory-utils'
import { readFile } from 'fs/promises'
import { join, basename, extname, dirname } from 'path'
import { logger } from '@/lib/logger'

const MEMORY_PATH = config.memoryDir

interface GraphNode {
  id: string
  label: string
  path: string
  directory: string
  linkCount: number
  incomingCount: number
  outgoingCount: number
  size: number
  tags: string[]
}

interface GraphEdge {
  id: string
  source: string
  target: string
}

/**
 * Extract frontmatter tags from markdown content.
 * Supports both `tags: [a, b]` and `tags:\n  - a\n  - b` formats.
 */
function extractTags(content: string): string[] {
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---/)
  if (!fmMatch) return []

  const fm = fmMatch[1]

  // Inline format: tags: [a, b, c] or tags: a, b, c
  const inlineMatch = fm.match(/tags:\s*\[([^\]]*)\]/)
  if (inlineMatch) {
    return inlineMatch[1].split(',').map(s => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
  }

  // Also try: tags: a, b, c (without brackets)
  const simpleMatch = fm.match(/tags:\s*(.+)/)
  if (simpleMatch && !simpleMatch[1].trim().startsWith('-')) {
    return simpleMatch[1].split(',').map(s => s.trim().replace(/^#/, '')).filter(Boolean)
  }

  // YAML list format: tags:\n  - a\n  - b
  const listMatch = fm.match(/tags:\s*\n((?:\s+-\s*.+\n?)+)/)
  if (listMatch) {
    return listMatch[1]
      .split('\n')
      .map(line => line.replace(/^\s+-\s*/, '').trim().replace(/^["']|["']$/g, '').replace(/^#/, ''))
      .filter(Boolean)
  }

  return []
}

// Simple in-memory cache to avoid rebuilding graph on every request
let cachedResult: { data: unknown; timestamp: number } | null = null
const CACHE_TTL_MS = 30_000 // 30 seconds

export async function GET(request: NextRequest) {
  const auth = requireRole(request, 'viewer')
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const limited = readLimiter(request)
  if (limited) return limited

  if (!MEMORY_PATH) {
    return NextResponse.json({ error: 'Memory directory not configured', nodes: [], edges: [] }, { status: 404 })
  }

  // Check cache
  const noCache = request.nextUrl.searchParams.get('nocache') === '1'
  if (!noCache && cachedResult && Date.now() - cachedResult.timestamp < CACHE_TTL_MS) {
    return NextResponse.json(cachedResult.data)
  }

  try {
    const graph = await buildLinkGraph(MEMORY_PATH)

    const nodes: GraphNode[] = []
    const edges: GraphEdge[] = []
    const edgeSet = new Set<string>()

    // Build nodes with metadata
    for (const node of Object.values(graph.nodes)) {
      const stem = basename(node.path, extname(node.path))
      const dir = dirname(node.path)

      // Extract tags from file content (best effort)
      let tags: string[] = []
      try {
        const content = await readFile(join(MEMORY_PATH, node.path), 'utf-8')
        tags = extractTags(content)
      } catch { /* skip */ }

      nodes.push({
        id: node.path,
        label: stem,
        path: node.path,
        directory: dir === '.' ? '(root)' : dir,
        linkCount: node.incoming.length + node.outgoing.length,
        incomingCount: node.incoming.length,
        outgoingCount: node.outgoing.length,
        size: 0, // We don't need file size for graph rendering
        tags,
      })

      // Build edges from outgoing links
      for (const target of node.outgoing) {
        const edgeKey = `${node.path}→${target}`
        if (!edgeSet.has(edgeKey)) {
          edgeSet.add(edgeKey)
          edges.push({
            id: edgeKey,
            source: node.path,
            target,
          })
        }
      }
    }

    // Compute directory stats for the legend
    const dirCounts = new Map<string, number>()
    for (const n of nodes) {
      const topDir = n.directory.split('/')[0] || '(root)'
      dirCounts.set(topDir, (dirCounts.get(topDir) || 0) + 1)
    }
    const directories = [...dirCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }))

    const result = {
      nodes,
      edges,
      totalFiles: graph.totalFiles,
      totalLinks: graph.totalLinks,
      orphanCount: graph.orphans.length,
      directories,
    }

    cachedResult = { data: result, timestamp: Date.now() }
    return NextResponse.json(result)
  } catch (err) {
    logger.error({ err }, 'Obsidian graph API error')
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
