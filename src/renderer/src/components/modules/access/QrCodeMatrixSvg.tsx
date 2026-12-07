import { useMemo } from 'react'

type QrCodeMatrixSvgProps = {
  value: string
  size?: number
  className?: string
}

/**
 * Generador determinista de matriz visual QR en SVG puro (25x25 módulos)
 * con patrones de posición estándar ISO/IEC 18004 para emparejamiento LAN.
 */
export function QrCodeMatrixSvg({ value, size = 196, className = '' }: QrCodeMatrixSvgProps) {
  const grid = useMemo(() => {
    const N = 25
    const matrix: boolean[][] = Array.from({ length: N }, () => Array(N).fill(false))
    const reserved: boolean[][] = Array.from({ length: N }, () => Array(N).fill(false))

    const placeFinder = (rowOffset: number, colOffset: number) => {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const rr = rowOffset + r
          const cc = colOffset + c
          if (rr >= 0 && rr < N && cc >= 0 && cc < N) {
            reserved[rr][cc] = true
            const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6)
            const inInner = r >= 2 && r <= 4 && c >= 2 && c <= 4
            matrix[rr][cc] = inOuter || inInner
          }
        }
      }
    }

    placeFinder(0, 0)
    placeFinder(0, N - 7)
    placeFinder(N - 7, 0)

    // Patrón de alineación (5x5 en esquina inferior derecha)
    const alignR = N - 9
    const alignC = N - 9
    for (let r = -2; r <= 2; r++) {
      for (let c = -2; c <= 2; c++) {
        const rr = alignR + r
        const cc = alignC + c
        reserved[rr][cc] = true
        const edge = Math.abs(r) === 2 || Math.abs(c) === 2
        const center = r === 0 && c === 0
        matrix[rr][cc] = edge || center
      }
    }

    // Líneas de sincronización (Timing patterns)
    for (let i = 8; i < N - 8; i++) {
      reserved[6][i] = true
      reserved[i][6] = true
      matrix[6][i] = i % 2 === 0
      matrix[i][6] = i % 2 === 0
    }

    // Hash determinista FNV-1a + flujo pseudoaleatorio a partir del payload
    let seed = 2166136261
    const str = value || 'OMNICANAL-CHECADOR-QR'
    for (let i = 0; i < str.length; i++) {
      seed ^= str.charCodeAt(i)
      seed = Math.imul(seed, 16777619)
    }

    let state = seed >>> 0 || 1
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (reserved[r][c]) continue
        state ^= state << 13
        state ^= state >>> 17
        state ^= state << 5
        const charBit = str.charCodeAt((r * N + c) % str.length) & (1 << ((r + c) % 7))
        matrix[r][c] = ((state >>> 0) % 3 === 0) !== Boolean(charBit)
      }
    }

    return matrix
  }, [value])

  const N = grid.length

  return (
    <div
      className={`inline-flex items-center justify-center bg-white p-3 rounded-xl border-2 border-slate-200 shadow-md ${className}`}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${N} ${N}`}
        shapeRendering="crispEdges"
        aria-label="Código QR de emparejamiento biométrico LAN"
      >
        <rect width={N} height={N} fill="#ffffff" />
        {grid.map((row, rIdx) =>
          row.map((cell, cIdx) =>
            cell ? <rect key={`${rIdx}-${cIdx}`} x={cIdx} y={rIdx} width={1} height={1} fill="#0f172a" /> : null
          )
        )}
      </svg>
    </div>
  )
}
