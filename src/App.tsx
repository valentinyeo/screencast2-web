import { useState, useRef, useCallback } from 'react'

// Minimal state - no objects allocated until needed
export default function App() {
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)

  // Refs are null until recording starts - no memory allocated
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[] | null>(null)
  const timer = useRef<number | null>(null)
  const stream = useRef<MediaStream | null>(null)

  const start = useCallback(async () => {
    try {
      // Only allocate stream when recording starts
      stream.current = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: true
      })

      // Try mic - fail silently
      try {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: true })
        mic.getAudioTracks().forEach(t => stream.current!.addTrack(t))
      } catch {}

      // Allocate chunks array only when needed
      chunks.current = []

      recorder.current = new MediaRecorder(stream.current, {
        mimeType: 'video/webm;codecs=vp9',
        videoBitsPerSecond: 3000000
      })

      recorder.current.ondataavailable = e => {
        if (e.data.size > 0) chunks.current!.push(e.data)
      }

      recorder.current.onstop = () => {
        // Process and immediately free memory
        const blob = new Blob(chunks.current!, { type: 'video/webm' })
        const url = URL.createObjectURL(blob)

        const a = document.createElement('a')
        a.href = url
        a.download = `screencast-${Date.now()}.webm`
        a.click()

        // Free all resources immediately
        setTimeout(() => {
          URL.revokeObjectURL(url)
          chunks.current = null
          stream.current?.getTracks().forEach(t => t.stop())
          stream.current = null
          recorder.current = null
        }, 100)
      }

      recorder.current.start(1000)
      setRecording(true)
      setSeconds(0)

      timer.current = window.setInterval(() => setSeconds(s => s + 1), 1000)
    } catch (e) {
      console.error(e)
    }
  }, [])

  const stop = useCallback(() => {
    recorder.current?.stop()
    if (timer.current) {
      clearInterval(timer.current)
      timer.current = null
    }
    setRecording(false)
  }, [])

  const m = Math.floor(seconds / 60)
  const s = seconds % 60

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      height: '100vh',
      background: '#1a1a2e',
      color: '#eee',
      fontFamily: 'system-ui'
    }}>
      <h1 style={{ fontSize: 20, margin: 0, marginBottom: 24 }}>Screencast 2</h1>

      {recording ? (
        <>
          <div style={{ fontSize: 40, fontFamily: 'monospace', color: '#e94560', marginBottom: 16 }}>
            {String(m).padStart(2,'0')}:{String(s).padStart(2,'0')}
          </div>
          <button onClick={stop} style={btnStyle('#333', '#e94560')}>Stop</button>
        </>
      ) : (
        <>
          <button onClick={start} style={btnStyle('#e94560', 'transparent')}>Record</button>
          <p style={{ color: '#666', fontSize: 11, marginTop: 12 }}>Click to start</p>
        </>
      )}
    </div>
  )
}

const btnStyle = (bg: string, border: string): React.CSSProperties => ({
  background: bg,
  color: '#fff',
  border: border ? `2px solid ${border}` : 'none',
  borderRadius: 40,
  width: 70,
  height: 70,
  fontSize: 13,
  cursor: 'pointer'
})
