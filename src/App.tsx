import { useState, useRef, useCallback, useEffect } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { downloadDir } from '@tauri-apps/api/path'

type RecordingState = 'idle' | 'recording'

export default function App() {
  const [state, setState] = useState<RecordingState>('idle')
  const [seconds, setSeconds] = useState(0)
  const [version, setVersion] = useState('')

  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[] | null>(null)
  const timer = useRef<number | null>(null)
  const stream = useRef<MediaStream | null>(null)

  // Get version on mount
  useEffect(() => {
    invoke<string>('get_version').then(setVersion).catch(() => {})
  }, [])

  // Listen for toggle-recording event from tray/hotkey
  useEffect(() => {
    const unlisten = listen('toggle-recording', () => {
      if (state === 'idle') {
        start()
      } else {
        stop()
      }
    })
    return () => { unlisten.then(fn => fn()) }
  }, [state])

  const start = useCallback(async () => {
    try {
      stream.current = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: true
      })

      // Try mic
      try {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: true })
        mic.getAudioTracks().forEach(t => stream.current!.addTrack(t))
      } catch {}

      chunks.current = []

      // Try AV1 first (best compression), fall back to VP9
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=av01')
        ? 'video/webm;codecs=av01'
        : 'video/webm;codecs=vp9'

      recorder.current = new MediaRecorder(stream.current, {
        mimeType,
        videoBitsPerSecond: 1000000  // 1 Mbps - excellent for screen content with AV1
      })

      recorder.current.ondataavailable = e => {
        if (e.data.size > 0) chunks.current!.push(e.data)
      }

      recorder.current.onstop = async () => {
        const blob = new Blob(chunks.current!, { type: 'video/webm' })
        const url = URL.createObjectURL(blob)
        const filename = `screencast-${Date.now()}.webm`

        // Get downloads directory
        let dir = ''
        try {
          dir = await downloadDir()
        } catch {
          dir = ''
        }

        const a = document.createElement('a')
        a.href = url
        a.download = filename
        a.click()

        // Open folder with file selected
        if (dir) {
          const fullPath = `${dir}\\${filename}`
          setTimeout(() => {
            invoke('open_folder', { path: fullPath }).catch(() => {})
          }, 500)
        }

        // Cleanup
        setTimeout(() => {
          URL.revokeObjectURL(url)
          chunks.current = null
          stream.current?.getTracks().forEach(t => t.stop())
          stream.current = null
          recorder.current = null
        }, 100)

        // Update tray state
        invoke('set_recording_state', { recording: false }).catch(() => {})
      }

      recorder.current.start(1000)
      setState('recording')
      setSeconds(0)

      // Update tray state
      invoke('set_recording_state', { recording: true }).catch(() => {})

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
    setState('idle')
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
      fontFamily: 'system-ui',
      position: 'relative'
    }}>
      <h1 style={{ fontSize: 20, margin: 0, marginBottom: 24 }}>Screencast 2</h1>

      {state === 'recording' ? (
        <>
          <div style={{ fontSize: 40, fontFamily: 'monospace', color: '#e94560', marginBottom: 16 }}>
            {String(m).padStart(2,'0')}:{String(s).padStart(2,'0')}
          </div>
          <button onClick={stop} style={btnStyle('#333', '#e94560')}>Stop</button>
        </>
      ) : (
        <>
          <button onClick={start} style={btnStyle('#e94560', 'transparent')}>Record</button>
          <p style={{ color: '#666', fontSize: 11, marginTop: 12 }}>
            Press Ctrl+Shift+R or click to start
          </p>
        </>
      )}

      {/* Version footer */}
      <div style={{
        position: 'absolute',
        bottom: 8,
        right: 12,
        fontSize: 10,
        color: '#444'
      }}>
        v{version}
      </div>
    </div>
  )
}

const btnStyle = (bg: string, border: string): React.CSSProperties => ({
  background: bg,
  color: '#fff',
  border: border ? `2px solid ${border}` : 'none',
  borderRadius: '50%',
  width: 140,
  height: 140,
  fontSize: 18,
  fontWeight: 600,
  cursor: 'pointer',
  transition: 'transform 0.1s, box-shadow 0.1s',
  boxShadow: '0 4px 20px rgba(233, 69, 96, 0.3)'
})
