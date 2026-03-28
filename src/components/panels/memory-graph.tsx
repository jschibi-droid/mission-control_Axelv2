'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { GraphCanvas, GraphCanvasRef, type Theme, type GraphNode as ReagraphNode, type GraphEdge as ReagraphEdge, type InternalGraphNode } from 'reagraph'
import { useMissionControl } from '@/store'

// --- Data interfaces ---

interface AgentFileInfo {
  path: string
  chunks: number
  textSize: number
}

interface AgentGraphData {
  name: string
  dbSize: number
  totalChunks: number
  totalFiles: number
  files: AgentFileInfo[]
}

// Knowledge graph interfaces
interface KGNode {
  id: string
  label: string
  path: string
  directory: string
  linkCount: number
  incomingCount: number
  outgoingCount: number
  tags: string[]
}

interface KGEdge {
  id: string
  source: string
  target: string
}

interface KGData {
  nodes: KGNode[]
  edges: KGEdge[]
  totalFiles: number
  totalLinks: number
  orphanCount: number
  directories: { name: string; count: number }[]
}

// --- Directory-to-color mapping (Catppuccin Mocha palette) ---

const DIR_COLORS: Record<string, string> = {
  'agents':       '#cba6f7', // mauve
  'memory':       '#94e2d5', // teal
  'planning':     '#89b4fa', // blue
  'policies':     '#f9e2af', // yellow
  'references':   '#fab387', // peach
  'second-brain': '#a6e3a1', // green
  'workflows':    '#f5c2e7', // pink
  'commands':     '#74c7ec', // sapphire
  'directives':   '#eba0ac', // maroon
  'config':       '#89dceb', // sky
  'bridge':       '#b4befe', // lavender
  'handoffs':     '#f38ba8', // red
  'docs':         '#cdd6f4', // text
  'evals':        '#bac2de', // subtext1
  'skills':       '#cba6f7', // mauve
  'factory':      '#94e2d5', // teal
  'execution':    '#89b4fa', // blue
  'scorecards':   '#fab387', // peach
  'offers':       '#a6e3a1', // green
  'canvas':       '#f5c2e7', // pink
  'workspace':    '#74c7ec', // sapphire
  'trigger':      '#eba0ac', // maroon
  'Templates':    '#f9e2af', // yellow
  'packages':     '#89dceb', // sky
  '(root)':       '#b4befe', // lavender
}

const FALLBACK_COLOR = '#6c7086'

function getDirectoryColor(directory: string): string {
  const topDir = directory.split('/')[0]
  return DIR_COLORS[topDir] || FALLBACK_COLOR
}

// --- Agent memory palette (existing) ---

const AGENT_COLORS = [
  '#b4befe', '#cba6f7', '#f5c2e7', '#89b4fa', '#74c7ec',
  '#89dceb', '#94e2d5', '#a6e3a1', '#f9e2af', '#fab387',
  '#eba0ac', '#f38ba8', '#cdd6f4', '#bac2de', '#a6adc8',
  '#b4befe', '#cba6f7',
]

function getFileColor(filePath: string): string {
  if (filePath.startsWith('sessions/') || filePath.includes('/sessions/')) return '#89dceb'
  if (filePath.startsWith('memory/') || filePath.includes('/memory/')) return '#94e2d5'
  if (filePath.startsWith('knowledge') || filePath.includes('/knowledge')) return '#b4befe'
  if (filePath.endsWith('.md')) return '#f9e2af'
  if (filePath.endsWith('.json') || filePath.endsWith('.jsonl')) return '#cba6f7'
  return '#89b4fa'
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
}

// --- Obsidian graph theme ---

const obsidianTheme: Theme = {
  canvas: {
    background: '#11111b',
    fog: '#11111b',
  },
  node: {
    fill: '#6c7086',
    activeFill: '#cba6f7',
    opacity: 1,
    selectedOpacity: 1,
    inactiveOpacity: 0.1,
    label: {
      color: '#cdd6f4',
      stroke: '#11111b',
      activeColor: '#f5f5f7',
    },
  },
  ring: {
    fill: '#6c7086',
    activeFill: '#cba6f7',
  },
  edge: {
    fill: '#45475a',
    activeFill: '#cba6f7',
    opacity: 0.15,
    selectedOpacity: 0.5,
    inactiveOpacity: 0.03,
    label: {
      color: '#6c7086',
      activeColor: '#cdd6f4',
    },
  },
  arrow: {
    fill: '#45475a',
    activeFill: '#cba6f7',
  },
  lasso: {
    background: 'rgba(203, 166, 247, 0.08)',
    border: 'rgba(203, 166, 247, 0.25)',
  },
}

// --- Component ---

type GraphMode = 'knowledge' | 'agents'

export function MemoryGraph() {
  const t = useTranslations('memoryGraph')
  const { memoryGraphAgents, setMemoryGraphAgents } = useMissionControl()
  const agents = memoryGraphAgents || []

  // Graph mode toggle
  const [graphMode, setGraphMode] = useState<GraphMode>('knowledge')

  // Agent mode state
  const [selectedAgent, setSelectedAgent] = useState<string>('all')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedFile, setSelectedFile] = useState<AgentFileInfo | null>(null)
  const [actives, setActives] = useState<string[]>([])
  const [hoveredNode, setHoveredNode] = useState<{ label: string; sub?: string } | null>(null)

  // Knowledge graph state
  const [kgData, setKgData] = useState<KGData | null>(null)
  const [kgLoading, setKgLoading] = useState(false)
  const [kgError, setKgError] = useState<string | null>(null)
  const [kgSearch, setKgSearch] = useState('')
  const [kgSelectedDir, setKgSelectedDir] = useState<string>('all')
  const [selectedKGNode, setSelectedKGNode] = useState<KGNode | null>(null)

  const graphRef = useRef<GraphCanvasRef | null>(null)

  // Fetch agent data
  const fetchAgentData = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/memory/graph?agent=all')
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || `HTTP ${res.status}`)
      }
      const data = await res.json()
      setMemoryGraphAgents(data.agents || [])
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load')
    } finally {
      setIsLoading(false)
    }
  }, [setMemoryGraphAgents])

  // Fetch knowledge graph data
  const fetchKGData = useCallback(async () => {
    setKgLoading(true)
    setKgError(null)
    try {
      const res = await fetch('/api/memory/obsidian-graph')
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || `HTTP ${res.status}`)
      }
      const data: KGData = await res.json()
      setKgData(data)
    } catch (err: unknown) {
      setKgError(err instanceof Error ? err.message : 'Failed to load')
    } finally {
      setKgLoading(false)
    }
  }, [])

  // Auto-fetch on mount / mode change
  useEffect(() => {
    if (graphMode === 'agents' && memoryGraphAgents === null) {
      fetchAgentData()
    }
    if (graphMode === 'knowledge' && !kgData) {
      fetchKGData()
    }
  }, [graphMode, memoryGraphAgents, kgData, fetchAgentData, fetchKGData])

  // === Knowledge Graph nodes/edges ===
  const { kgNodes, kgEdges, kgStats } = useMemo(() => {
    if (!kgData) return { kgNodes: [], kgEdges: [], kgStats: { files: 0, links: 0, orphans: 0 } }

    let filteredNodes = kgData.nodes
    if (kgSelectedDir !== 'all') {
      filteredNodes = filteredNodes.filter(n => {
        const topDir = n.directory.split('/')[0]
        return topDir === kgSelectedDir
      })
    }
    if (kgSearch) {
      const q = kgSearch.toLowerCase()
      filteredNodes = filteredNodes.filter(n =>
        n.label.toLowerCase().includes(q) ||
        n.path.toLowerCase().includes(q) ||
        n.tags.some(tag => tag.toLowerCase().includes(q))
      )
    }

    const nodeIds = new Set(filteredNodes.map(n => n.id))

    const nodes: ReagraphNode[] = filteredNodes.map(n => {
      const color = getDirectoryColor(n.directory)
      const size = Math.max(2, Math.min(12, 2 + Math.sqrt(n.linkCount) * 1.2))
      return {
        id: n.id,
        label: n.label,
        fill: color,
        size,
        data: n,
      }
    })

    // Only include edges where both source and target are visible
    const edges: ReagraphEdge[] = kgData.edges
      .filter(e => nodeIds.has(e.source) && nodeIds.has(e.target))
      .map(e => ({
        id: e.id,
        source: e.source,
        target: e.target,
      }))

    return {
      kgNodes: nodes,
      kgEdges: edges,
      kgStats: {
        files: filteredNodes.length,
        links: edges.length,
        orphans: filteredNodes.filter(n => n.linkCount === 0).length,
      },
    }
  }, [kgData, kgSelectedDir, kgSearch])

  // === Agent Graph nodes/edges (existing logic) ===
  const { graphNodes, graphEdges } = useMemo(() => {
    if (!agents.length) return { graphNodes: [], graphEdges: [] }

    const nodes: ReagraphNode[] = []
    const edges: ReagraphEdge[] = []

    if (selectedAgent === 'all') {
      agents.forEach((agent, i) => {
        const color = AGENT_COLORS[i % AGENT_COLORS.length]
        const hubSize = Math.max(5, Math.min(15, 4 + Math.sqrt(agent.totalChunks) * 0.8))
        nodes.push({ id: `hub-${agent.name}`, label: agent.name, fill: color, size: hubSize })

        const maxFiles = 25
        agent.files.slice(0, maxFiles).forEach((file, fi) => {
          const fileSize = Math.max(1.5, Math.min(5, 1 + Math.sqrt(file.chunks) * 0.6))
          const fileColor = getFileColor(file.path)
          const nodeId = `file-${agent.name}-${fi}`
          nodes.push({ id: nodeId, label: '', fill: fileColor, size: fileSize, data: { filePath: file.path, chunks: file.chunks, textSize: file.textSize, agentName: agent.name } })
          edges.push({ id: `edge-hub-${agent.name}-${nodeId}`, source: `hub-${agent.name}`, target: nodeId, fill: color })
        })
      })
    } else {
      const agent = agents.find(a => a.name === selectedAgent)
      if (!agent) return { graphNodes: [], graphEdges: [] }

      const agentIdx = agents.indexOf(agent)
      const color = AGENT_COLORS[agentIdx % AGENT_COLORS.length]
      const hubSize = Math.max(6, Math.min(18, 5 + Math.sqrt(agent.totalChunks) * 0.8))
      nodes.push({ id: `hub-${agent.name}`, label: agent.name, fill: color, size: hubSize })

      let files = agent.files
      if (searchQuery) {
        const q = searchQuery.toLowerCase()
        files = files.filter(f => f.path.toLowerCase().includes(q))
      }

      files.slice(0, 120).forEach((file, fi) => {
        const fileSize = Math.max(2, Math.min(8, 2 + Math.sqrt(file.chunks) * 0.8))
        const fileColor = getFileColor(file.path)
        const nodeId = `file-${agent.name}-${fi}`
        nodes.push({ id: nodeId, label: file.path.split('/').pop() || file.path, fill: fileColor, size: fileSize, data: { filePath: file.path, chunks: file.chunks, textSize: file.textSize, agentName: agent.name } })
        edges.push({ id: `edge-hub-${agent.name}-${nodeId}`, source: `hub-${agent.name}`, target: nodeId, fill: color })
      })

      const dirMap = new Map<string, string[]>()
      files.slice(0, 120).forEach((file, fi) => {
        const dir = file.path.split('/').slice(0, -1).join('/')
        if (!dir) return
        const nodeId = `file-${agent.name}-${fi}`
        if (!dirMap.has(dir)) dirMap.set(dir, [])
        dirMap.get(dir)!.push(nodeId)
      })
      for (const ids of dirMap.values()) {
        for (let i = 0; i < ids.length - 1 && i < 5; i++) {
          edges.push({ id: `edge-dir-${ids[i]}-${ids[i + 1]}`, source: ids[i], target: ids[i + 1] })
        }
      }
    }

    return { graphNodes: nodes, graphEdges: edges }
  }, [agents, selectedAgent, searchQuery])

  // Auto-fit graph
  const activeNodes = graphMode === 'knowledge' ? kgNodes : graphNodes
  useEffect(() => {
    if (!activeNodes.length) return
    const t1 = setTimeout(() => graphRef.current?.fitNodesInView(undefined, { animated: false }), 800)
    const t2 = setTimeout(() => graphRef.current?.fitNodesInView(undefined, { animated: false }), 2500)
    const t3 = setTimeout(() => graphRef.current?.fitNodesInView(undefined, { animated: false }), 5000)
    const t4 = setTimeout(() => graphRef.current?.fitNodesInView(undefined, { animated: false }), 8000)
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); clearTimeout(t4) }
  }, [activeNodes.length, selectedAgent, graphMode, kgSelectedDir])

  // Navigation helpers (agent mode)
  const goBack = useCallback(() => {
    setSelectedAgent('all')
    setSelectedFile(null)
    setSearchQuery('')
    setActives([])
    setHoveredNode(null)
  }, [])

  const drillInto = useCallback((agentName: string) => {
    setSelectedAgent(agentName)
    setSelectedFile(null)
    setSearchQuery('')
    setActives([])
    setHoveredNode(null)
  }, [])

  // Interaction handlers (agent mode)
  const handleAgentNodeClick = useCallback((node: InternalGraphNode) => {
    const id = node.id
    if (id.startsWith('hub-') && selectedAgent === 'all') {
      drillInto(id.replace('hub-', ''))
    } else if (id.startsWith('hub-') && selectedAgent !== 'all') {
      goBack()
    } else if (id.startsWith('file-') && node.data) {
      const { filePath, chunks, textSize } = node.data as { filePath: string; chunks: number; textSize: number }
      setSelectedFile({ path: filePath, chunks, textSize })
    }
  }, [selectedAgent, drillInto, goBack])

  // Interaction handlers (knowledge mode)
  const handleKGNodeClick = useCallback((node: InternalGraphNode) => {
    if (node.data) {
      setSelectedKGNode(node.data as KGNode)
    }
  }, [])

  const handleNodeHover = useCallback((node: InternalGraphNode) => {
    setActives([node.id])
    if (graphMode === 'knowledge' && node.data) {
      const d = node.data as KGNode
      const tagStr = d.tags.length > 0 ? ` · #${d.tags.join(' #')}` : ''
      setHoveredNode({
        label: d.path,
        sub: `${d.incomingCount}↙ ${d.outgoingCount}↗ (${d.linkCount} total)${tagStr}`,
      })
    } else if (node.data) {
      const d = node.data as { filePath: string; chunks: number; textSize: number; agentName: string }
      setHoveredNode({ label: d.filePath, sub: `${d.chunks} chunks / ${formatBytes(d.textSize)}` })
    } else if (node.id.startsWith('hub-')) {
      const name = node.id.replace('hub-', '')
      const agent = agents.find(a => a.name === name)
      if (agent) {
        setHoveredNode({ label: agent.name, sub: `${agent.totalChunks} chunks / ${agent.totalFiles} files / ${formatBytes(agent.dbSize)}` })
      }
    }
  }, [agents, graphMode])

  const handleNodeUnhover = useCallback(() => {
    setActives([])
    setHoveredNode(null)
  }, [])

  const handleCanvasClick = useCallback(() => {
    setActives([])
    setSelectedFile(null)
    setSelectedKGNode(null)
    setHoveredNode(null)
  }, [])

  // --- Stats for agent mode ---
  const agentStats = useMemo(() => {
    const totalAgents = agents.length
    const totalFiles = agents.reduce((s, a) => s + a.totalFiles, 0)
    const totalChunks = agents.reduce((s, a) => s + a.totalChunks, 0)
    const totalSize = agents.reduce((s, a) => s + a.dbSize, 0)
    return { totalAgents, totalFiles, totalChunks, totalSize }
  }, [agents])

  // --- Top directories for directory filter (knowledge mode) ---
  const topDirs = useMemo(() => {
    if (!kgData) return []
    return kgData.directories.filter(d => d.count >= 2).slice(0, 15)
  }, [kgData])

  // --- Determine loading/error state ---
  const loading = graphMode === 'knowledge' ? kgLoading : isLoading
  const currentError = graphMode === 'knowledge' ? kgError : error
  const noData = graphMode === 'knowledge' ? (!kgData || kgData.nodes.length === 0) : !agents.length

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full" style={{ background: '#11111b' }}>
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full border-2 border-[#cba6f7]/30 border-t-[#cba6f7] animate-spin" />
          <span className="text-[#6c7086] text-sm font-mono">{t('loading')}</span>
        </div>
      </div>
    )
  }

  if (currentError) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3" style={{ background: '#11111b' }}>
        <span className="text-[#f38ba8] text-sm">{currentError}</span>
        <button onClick={graphMode === 'knowledge' ? fetchKGData : fetchAgentData} className="px-3 py-1.5 text-xs rounded-md bg-[#1e1e2e] border border-[#45475a] text-[#cdd6f4] hover:border-[#cba6f7]/50 transition-colors">
          {t('retry')}
        </button>
      </div>
    )
  }

  if (noData && !loading) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-2" style={{ background: '#11111b' }}>
        <span className="text-[#6c7086] text-sm">
          {graphMode === 'knowledge' ? 'No markdown files found' : t('noMemoryDatabases')}
        </span>
        <span className="text-[#45475a] text-xs">
          {graphMode === 'knowledge' ? 'Point OPENCLAW_MEMORY_DIR at your Obsidian vault' : t('noMemoryDatabasesHint')}
        </span>
        {/* Mode toggle even on empty state */}
        <div className="flex items-center gap-1 mt-4">
          <ModeToggle mode={graphMode} onModeChange={setGraphMode} />
        </div>
      </div>
    )
  }

  const activeAgent = selectedAgent !== 'all' ? agents.find(a => a.name === selectedAgent) : null

  const currentNodes = graphMode === 'knowledge' ? kgNodes : graphNodes
  const currentEdges = graphMode === 'knowledge' ? kgEdges : graphEdges

  return (
    <div className="relative h-full w-full overflow-hidden" style={{ background: '#11111b' }}>
      {/* Full-bleed graph canvas */}
      <GraphCanvas
        ref={graphRef}
        nodes={currentNodes}
        edges={currentEdges}
        theme={obsidianTheme}
        layoutType="forceDirected2d"
        layoutOverrides={{
          linkDistance: graphMode === 'knowledge' ? 60 : (selectedAgent === 'all' ? 80 : 100),
          nodeStrength: graphMode === 'knowledge' ? -40 : (selectedAgent === 'all' ? -60 : -80),
        }}
        labelType="auto"
        edgeArrowPosition="none"
        animated={true}
        draggable={true}
        defaultNodeSize={4}
        minNodeSize={1.5}
        maxNodeSize={15}
        cameraMode="pan"
        actives={actives}
        onNodeClick={graphMode === 'knowledge' ? handleKGNodeClick : handleAgentNodeClick}
        onNodePointerOver={handleNodeHover}
        onNodePointerOut={handleNodeUnhover}
        onCanvasClick={handleCanvasClick}
      />

      {/* Floating top-left: Mode toggle + navigation */}
      <div className="absolute top-3 left-3 flex items-center gap-1.5 z-10">
        <ModeToggle mode={graphMode} onModeChange={(m) => {
          setGraphMode(m)
          setActives([])
          setHoveredNode(null)
          setSelectedFile(null)
          setSelectedKGNode(null)
        }} />

        {graphMode === 'knowledge' && topDirs.length > 0 && (
          <>
            <span className="text-[#313244] text-[10px] mx-0.5">|</span>
            <select
              value={kgSelectedDir}
              onChange={(e) => setKgSelectedDir(e.target.value)}
              className="px-2 py-1 text-[11px] font-mono rounded-md bg-[#1e1e2e]/80 backdrop-blur-xl border border-[#45475a]/50 text-[#cdd6f4] focus:outline-none focus:border-[#cba6f7]/40 transition-colors appearance-none cursor-pointer"
            >
              <option value="all">all directories</option>
              {topDirs.map(d => (
                <option key={d.name} value={d.name}>{d.name} ({d.count})</option>
              ))}
            </select>
          </>
        )}

        {graphMode === 'agents' && (
          <>
            <button
              onClick={goBack}
              className={`px-2.5 py-1 text-[11px] font-mono rounded-md backdrop-blur-xl transition-all ${
                selectedAgent === 'all'
                  ? 'bg-[#cba6f7]/15 text-[#cba6f7] border border-[#cba6f7]/25'
                  : 'bg-[#1e1e2e]/80 text-[#6c7086] border border-[#45475a]/50 hover:text-[#cdd6f4] hover:border-[#cba6f7]/30'
              }`}
            >
              {t('allAgents')}
            </button>
            {activeAgent && (
              <>
                <span className="text-[#45475a] text-[10px]">/</span>
                <span className="px-2.5 py-1 text-[11px] font-mono rounded-md bg-[#cba6f7]/15 text-[#cba6f7] border border-[#cba6f7]/25">
                  {activeAgent.name}
                </span>
              </>
            )}
          </>
        )}
      </div>

      {/* Floating stats (top-right) */}
      <div className="absolute top-3 right-3 flex items-center gap-3 z-10">
        {/* Search */}
        <input
          type="text"
          value={graphMode === 'knowledge' ? kgSearch : searchQuery}
          onChange={(e) => graphMode === 'knowledge' ? setKgSearch(e.target.value) : setSearchQuery(e.target.value)}
          placeholder={graphMode === 'knowledge' ? 'search files...' : t('filterFiles')}
          className="px-2.5 py-1 text-[11px] font-mono rounded-md bg-[#1e1e2e]/80 backdrop-blur-xl border border-[#45475a]/50 text-[#cdd6f4] placeholder-[#45475a] focus:outline-none focus:border-[#cba6f7]/40 w-40 transition-colors"
        />

        {/* Stats pill */}
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-[#1e1e2e]/80 backdrop-blur-xl border border-[#45475a]/30">
          {graphMode === 'knowledge' ? (
            <>
              <StatChip label="files" value={kgStats.files} />
              <Sep />
              <StatChip label="links" value={kgStats.links} />
              <Sep />
              <StatChip label="orphans" value={kgStats.orphans} />
            </>
          ) : (
            <>
              <StatChip label={t('statAgents')} value={agentStats.totalAgents} />
              <Sep />
              <StatChip label={t('statFiles')} value={agentStats.totalFiles} />
              <Sep />
              <StatChip label={t('statChunks')} value={agentStats.totalChunks} />
              <Sep />
              <StatChip label={t('statSize')} value={formatBytes(agentStats.totalSize)} />
            </>
          )}
        </div>
      </div>

      {/* Hover tooltip (bottom-center) */}
      {hoveredNode && (
        <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-10 pointer-events-none">
          <div className="px-3 py-2 rounded-lg bg-[#1e1e2e]/90 backdrop-blur-xl border border-[#45475a]/40 shadow-2xl shadow-black/40 max-w-md">
            <div className="text-[11px] font-mono text-[#cdd6f4] truncate">{hoveredNode.label}</div>
            {hoveredNode.sub && (
              <div className="text-[10px] font-mono text-[#6c7086] mt-0.5">{hoveredNode.sub}</div>
            )}
          </div>
        </div>
      )}

      {/* Selected node detail panel - Knowledge graph */}
      {selectedKGNode && graphMode === 'knowledge' && (
        <div className="absolute bottom-3 left-3 z-10 max-w-sm">
          <div className="px-4 py-3 rounded-lg bg-[#1e1e2e]/90 backdrop-blur-xl border border-[#45475a]/40 shadow-2xl shadow-black/40">
            <div className="flex items-center justify-between gap-4 mb-2">
              <h3 className="text-[12px] font-mono text-[#cdd6f4] font-semibold truncate">{selectedKGNode.label}</h3>
              <button onClick={() => setSelectedKGNode(null)} className="text-[#6c7086] hover:text-[#cdd6f4] text-xs transition-colors shrink-0">x</button>
            </div>
            <div className="text-[10px] font-mono text-[#585b70] mb-2 truncate">{selectedKGNode.path}</div>
            <div className="flex items-center gap-4 text-[10px] font-mono text-[#6c7086]">
              <span><span className="text-[#a6e3a1]">{selectedKGNode.incomingCount}</span> backlinks</span>
              <span><span className="text-[#89b4fa]">{selectedKGNode.outgoingCount}</span> outgoing</span>
            </div>
            {selectedKGNode.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {selectedKGNode.tags.map(tag => (
                  <span key={tag} className="px-1.5 py-0.5 text-[9px] font-mono rounded bg-[#cba6f7]/10 text-[#cba6f7]/80">#{tag}</span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Selected file detail panel - Agent mode */}
      {selectedFile && graphMode === 'agents' && (
        <div className="absolute bottom-3 left-3 z-10 max-w-sm">
          <div className="px-4 py-3 rounded-lg bg-[#1e1e2e]/90 backdrop-blur-xl border border-[#45475a]/40 shadow-2xl shadow-black/40">
            <div className="flex items-center justify-between gap-4 mb-2">
              <h3 className="text-[11px] font-mono text-[#cdd6f4] truncate">{selectedFile.path}</h3>
              <button onClick={() => setSelectedFile(null)} className="text-[#6c7086] hover:text-[#cdd6f4] text-xs transition-colors shrink-0">x</button>
            </div>
            <div className="flex items-center gap-4 text-[10px] font-mono text-[#6c7086]">
              <span><span className="text-[#cba6f7]">{selectedFile.chunks}</span> {t('chunks')}</span>
              <span><span className="text-[#89b4fa]">{formatBytes(selectedFile.textSize)}</span> {t('text')}</span>
            </div>
          </div>
        </div>
      )}

      {/* Color legend (bottom-right) - dynamic based on mode */}
      <div className="absolute bottom-3 right-3 z-10">
        <div className="px-3 py-2 rounded-lg bg-[#1e1e2e]/80 backdrop-blur-xl border border-[#45475a]/30">
          <div className="flex items-center gap-3 text-[9px] font-mono text-[#585b70] flex-wrap">
            {graphMode === 'knowledge' ? (
              <>
                {topDirs.slice(0, 8).map(d => (
                  <span key={d.name} className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: getDirectoryColor(d.name) }} />
                    {d.name}
                  </span>
                ))}
              </>
            ) : (
              <>
                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-[#89dceb]" />{t('legendSessions')}</span>
                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-[#94e2d5]" />{t('legendMemory')}</span>
                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-[#b4befe]" />{t('legendKnowledge')}</span>
                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-[#f9e2af]" />.md</span>
                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-[#cba6f7]" />.json</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Keyboard hint */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 text-[9px] font-mono text-[#313244] pointer-events-none select-none">
        {t('keyboardHint')}
      </div>
    </div>
  )
}

// --- Sub-components ---

function ModeToggle({ mode, onModeChange }: { mode: GraphMode; onModeChange: (m: GraphMode) => void }) {
  return (
    <div className="flex rounded-md bg-[#1e1e2e]/80 backdrop-blur-xl border border-[#45475a]/50 overflow-hidden">
      <button
        onClick={() => onModeChange('knowledge')}
        className={`px-2.5 py-1 text-[11px] font-mono transition-all ${
          mode === 'knowledge'
            ? 'bg-[#cba6f7]/15 text-[#cba6f7]'
            : 'text-[#6c7086] hover:text-[#cdd6f4]'
        }`}
      >
        knowledge
      </button>
      <button
        onClick={() => onModeChange('agents')}
        className={`px-2.5 py-1 text-[11px] font-mono transition-all ${
          mode === 'agents'
            ? 'bg-[#cba6f7]/15 text-[#cba6f7]'
            : 'text-[#6c7086] hover:text-[#cdd6f4]'
        }`}
      >
        agents
      </button>
    </div>
  )
}

function StatChip({ label, value }: { label: string; value: number | string }) {
  const display = typeof value === 'number' ? value.toLocaleString() : value
  return (
    <span className="text-[10px] font-mono">
      <span className="text-[#cdd6f4]">{display}</span>
      <span className="text-[#585b70] ml-1">{label}</span>
    </span>
  )
}

function Sep() {
  return <span className="text-[#313244]">|</span>
}
