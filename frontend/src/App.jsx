
import { useState, useRef, useEffect } from "react";
import "./App.css";


function downsample(values, count) {
  if (!values?.length) return [];
  const chunk = Math.max(1, Math.floor(values.length / count));
  const out = [];
  for (let i = 0; i < count; i++) {
    const start = i * chunk, end = Math.min(values.length, start + chunk);
    let peak = 0;
    for (let j = start; j < end; j++) peak = Math.max(peak, Math.abs(values[j]));
    out.push(peak);
  }
  return out;
}
function analyzeAudioBuffer(buffer) {
  const channel = buffer.getChannelData(0);
  const duration = buffer.duration;
  const waveform = downsample(channel, 220);
  const frames = 48, bins = 32, frameSize = 1024;
  const spectrogram = [];
  const energy = [], pitch = [];
  for (let f = 0; f < frames; f++) {
    const center = Math.floor((f / frames) * channel.length);
    const start = Math.max(0, center - frameSize / 2);
    const frame = Array.from({length: frameSize}, (_,i) => channel[Math.min(channel.length-1,start+i)] || 0);
    let rms = Math.sqrt(frame.reduce((s,v)=>s+v*v,0)/frame.length);
    energy.push(rms);
    // Autocorrelation pitch estimate (approximate, for visualization only)
    let bestLag=0,best=0;
    for(let lag= Math.floor(buffer.sampleRate/400); lag<=Math.floor(buffer.sampleRate/75);lag+=2){
      let corr=0; for(let i=0;i<frame.length-lag;i+=4)corr+=frame[i]*frame[i+lag];
      if(corr>best){best=corr;bestLag=lag;}
    }
    pitch.push(bestLag ? buffer.sampleRate/bestLag : 0);
    const row=[];
    for(let b=0;b<bins;b++){
      const k=Math.floor(1+ b* (frameSize/2-1)/bins);
      let re=0,im=0;
      for(let n=0;n<frameSize;n+=4){
        const a=2*Math.PI*k*n/frameSize; re+=frame[n]*Math.cos(a);im-=frame[n]*Math.sin(a);
      }
      row.push(Math.min(1,Math.sqrt(re*re+im*im)/120));
    }
    spectrogram.push(row);
  }
  return {duration,waveform,energy,pitch,spectrogram};
}
function AudioCharts({features}) {
  if(!features)return null;
  const poly=(data,w=700,h=130)=>data.map((v,i)=>`${(i/(data.length-1))*w},${h/2-v*(h/2-4)}`).join(" ");
  const normalizedEnergy=features.energy.map(v=>Math.min(1,v*5));
  const pitchVals=features.pitch.map(v=>v?Math.min(1,Math.max(0,(v-75)/325)):0);
  return <div className="audio-graphs">
    <h3>Voice Signal Visualizations</h3><p className="dashboard-caption">Visual features extracted from the analyzed audio.</p>
    <div className="audio-graph"><h4>Waveform · Amplitude over time</h4><svg viewBox="0 0 700 130" role="img"><line x1="0" y1="65" x2="700" y2="65" className="graph-axis"/><polyline points={poly(features.waveform.map(v=>v*2-1))} className="graph-line"/></svg><small>Time → · Relative amplitude</small></div>
    <div className="audio-graph"><h4>Spectrogram · Frequency intensity</h4><svg viewBox="0 0 700 180" role="img">{features.spectrogram.map((row,x)=>row.map((v,y)=><rect key={`${x}-${y}`} x={x*(700/features.spectrogram.length)} y={180-y*(180/row.length)} width={700/features.spectrogram.length+1} height={180/row.length+1} fill={`rgb(${Math.round(30+v*210)},${Math.round(45+v*120)},${Math.round(90+v*100)})`}/>))}</svg><small>Time → · Frequency ↑ · Intensity represented by brightness</small></div>
    <div className="audio-graph"><h4>Pitch contour · Approximate pitch variation</h4><svg viewBox="0 0 700 130" role="img"><polyline points={poly(pitchVals)} className="graph-line"/></svg><small>Time → · Estimated pitch (rough visualization)</small></div>
    <div className="audio-graph"><h4>Energy variation · Relative loudness</h4><svg viewBox="0 0 700 130" role="img"><polyline points={poly(normalizedEnergy)} className="graph-line"/></svg><small>Time → · RMS energy</small></div>
  </div>;
}

function App() {
  const [file, setFile] = useState(null);
  const [recording, setRecording] = useState(false);
  const [recordedFile, setRecordedFile] = useState(null);
  const [recordingTime, setRecordingTime] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [mode, setMode] = useState("upload");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [audioFeatures, setAudioFeatures] = useState(null);

  const [history, setHistory] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("emotionlens-history") || "[]");
    } catch {
      return [];
    }
  });

  const [journalText, setJournalText] = useState("");
  const [journalSaved, setJournalSaved] = useState(false);
  const [journalEntries, setJournalEntries] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("emotionlens-journal") || "[]");
    } catch {
      return [];
    }
  });

  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const fileInputRef = useRef(null);
  const streamRef = useRef(null);

  const audioToAnalyze = mode === "record" ? recordedFile : file;

  const emotionTips = {
    happy: {
      title: "Keep the moment",
      tip: "Take a moment to notice what is contributing to this positive feeling. You could write it down or share it with someone.",
      activity: "Capture one thing that made today feel good.",
    },
    sad: {
      title: "Give yourself space",
      tip: "You don't need to force yourself to feel differently. A gentle pause may help.",
      activity: "Write a few words about what is on your mind, without judging them.",
    },
    angry: {
      title: "Pause before reacting",
      tip: "A short pause and slower breathing can help create a little space before your next action.",
      activity: "Try inhaling gently for 4 seconds and exhaling for 6 seconds, for one minute.",
    },
    fearful: {
      title: "Ground yourself",
      tip: "Bring your attention back to your surroundings, one small step at a time.",
      activity: "Name 5 things you see, 4 things you feel, and 3 things you hear.",
    },
    disgust: {
      title: "Take a reset",
      tip: "If this feeling is uncomfortable, step away from the trigger if possible and give yourself a moment.",
      activity: "Stretch, drink some water, or change your surroundings briefly.",
    },
    surprised: {
      title: "Notice what changed",
      tip: "Surprise can come from many things. Take a moment to understand what caught your attention.",
      activity: "Describe the unexpected event in one sentence.",
    },
    neutral: {
      title: "Check in with yourself",
      tip: "Neutral is a valid state too. You can simply observe how you are feeling.",
      activity: "Take three relaxed breaths and notice your surroundings.",
    },
    calm: {
      title: "Protect your calm",
      tip: "If you feel calm, you may want to make space for the activities that help you stay balanced.",
      activity: "Take a mindful minute and notice your breathing.",
    },
  };

  const emotions = [
    { name: "Happy", icon: "😊" },
    { name: "Sad", icon: "😔" },
    { name: "Angry", icon: "😡" },
    { name: "Fearful", icon: "😨" },
    { name: "Disgust", icon: "🤢" },
    { name: "Surprised", icon: "😲" },
    { name: "Neutral", icon: "😐" },
    { name: "Calm", icon: "😌" },
  ];

  // RECORDING TIMER
  useEffect(() => {
    if (recording) {
      timerRef.current = setInterval(() => {
        setRecordingTime((prev) => prev + 1);
      }, 1000);
    } else {
      clearInterval(timerRef.current);
    }

    return () => clearInterval(timerRef.current);
  }, [recording]);

  const formatTime = (seconds) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;

    return `${String(minutes).padStart(2, "0")}:${String(
      remainingSeconds
    ).padStart(2, "0")}`;
  };

  const resetAnalysis = () => {
    setError("");
    setResult(null);
  };

  // FILE SELECTION
  const handleFile = (selectedFile) => {
    if (!selectedFile) return;

    const allowedExtensions = ["mp3", "wav", "m4a", "webm", "ogg"];
    const extension = selectedFile.name.split(".").pop().toLowerCase();

    if (!allowedExtensions.includes(extension)) {
      setError("Please upload a supported audio file.");
      return;
    }

    setFile(selectedFile);
    setRecordedFile(null);
    setMode("upload");
    resetAnalysis();
  };

  // DRAG AND DROP
  const handleDrop = (event) => {
    event.preventDefault();
    setDragging(false);

    const droppedFile = event.dataTransfer.files[0];

    if (droppedFile) {
      handleFile(droppedFile);
    }
  };

  // RECORD AUDIO
  const startRecording = async () => {
    try {
      resetAnalysis();
      setFile(null);
      setRecordedFile(null);
      setRecordingTime(0);

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });

      streamRef.current = stream;

      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });

        const audioFile = new File(
          [blob],
          `EmotionLens-recording-${Date.now()}.webm`,
          {
            type: blob.type,
          }
        );

        setRecordedFile(audioFile);

        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }
      };

      recorder.start();
      setRecording(true);
      setMode("record");
    } catch {
      setError(
        "Microphone access failed. Please allow microphone permission and try again."
      );
    }
  };

  const stopRecording = () => {
    if (
      recorderRef.current &&
      recorderRef.current.state !== "inactive"
    ) {
      recorderRef.current.stop();
    }

    setRecording(false);
  };

  // HISTORY
  const saveHistoryEntry = (data) => {
    const entry = {
      id: Date.now(),
      emotion: data.predicted_emotion,
      confidence: data.confidence || {},
      date: new Date().toISOString(),
    };

    setHistory((prev) => {
      const updated = [entry, ...prev].slice(0, 30);
      localStorage.setItem(
        "emotionlens-history",
        JSON.stringify(updated)
      );
      return updated;
    });
  };

  // ANALYZE AUDIO
  const handleAnalyze = async () => {
    if (!audioToAnalyze) {
      setError("Please upload an audio file or record your voice first.");
      return;
    }

    setError("");
    setResult(null);
    setLoading(true);

    try {
      const formData = new FormData();
      formData.append("audio", audioToAnalyze);

      const response = await fetch(
        "http://127.0.0.1:5000/predict",
        {
          method: "POST",
          body: formData,
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Audio analysis failed.");
      }

      let features = null;
      try {
        const audioContext = new (window.AudioContext || window.webkitAudioContext)();
        const decoded = await audioContext.decodeAudioData(await audioToAnalyze.arrayBuffer());
        features = analyzeAudioBuffer(decoded);
        await audioContext.close();
      } catch (featureError) {
        console.warn("Audio graph extraction unavailable:", featureError);
      }
      setAudioFeatures(features);
      setResult(data);
      saveHistoryEntry(data);
      setJournalText("");
      setJournalSaved(false);
    } catch (err) {
      setError(
        err.message ||
          "Unable to connect to EmotionLens AI. Make sure the backend is running."
      );
    } finally {
      setLoading(false);
    }
  };

 // SAVE REFLECTION JOURNAL
  const saveJournal = () => {
    if (!journalText.trim() || !result) return;

    try {
      const newEntry = {
        id: Date.now(),
        emotion: result.predicted_emotion,
        text: journalText.trim(),
        date: new Date().toISOString(),
      };

      const updatedEntries = [newEntry, ...journalEntries].slice(0, 50);
      localStorage.setItem("emotionlens-journal", JSON.stringify(updatedEntries));
      setJournalEntries(updatedEntries);
      setJournalSaved(true);
      setJournalText("");
    } catch (error) {
      console.error("Failed to save reflection:", error);
      alert("Unable to save reflection. Please try again.");
    }
  };

  // CLEAR SAVED REFLECTIONS
  const clearJournal = () => {
    if (window.confirm("Clear all saved reflections?")) {
      localStorage.removeItem("emotionlens-journal");
      setJournalEntries([]);
    }
  };

  // CLEAR HISTORY
  const clearHistory = () => {
    if (window.confirm("Clear all saved emotion history?")) {
      localStorage.removeItem("emotionlens-history");
      setHistory([]);
    }
  };

  // CLEAR AUDIO
  const clearAudio = () => {
    setFile(null);
    setRecordedFile(null);
    setResult(null);
    setError("");
    setRecordingTime(0);

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  // NAVIGATION
  const scrollToAnalyzer = () => {
    document.getElementById("analyzer")?.scrollIntoView({
      behavior: "smooth",
    });
  };

  // ANALYTICS CALCULATIONS
  const emotionStats = history.reduce((stats, entry) => {
    const key = String(entry.emotion).toLowerCase();
    stats[key] = (stats[key] || 0) + 1;
    return stats;
  }, {});

  const totalAnalyses = history.length;

  const mostFrequentEmotion =
    totalAnalyses > 0
      ? Object.entries(emotionStats).sort(
          (a, b) => b[1] - a[1]
        )[0]
      : null;

  // DOWNLOAD ANALYSIS REPORT WITH EMBEDDED VISUALIZATIONS
  const downloadReport = () => {
    if (!result) return;
    const emotion = result.predicted_emotion;
    const key = String(emotion || "neutral").toLowerCase();
    const insight = emotionTips[key] || emotionTips.neutral;
    const confidenceText = Object.entries(result.confidence || {}).sort((a,b)=>Number(b[1])-Number(a[1]));
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
    const lineSvg = (data, title) => {
      if(!data?.length)return `<p>Graph unavailable</p>`;
      const pts=data.map((v,i)=>`${i/(data.length-1)*700},${65-v*60}`).join(" ");
      return `<section><h3>${title}</h3><svg viewBox="0 0 700 130" width="100%" xmlns="http://www.w3.org/2000/svg"><line x1="0" y1="65" x2="700" y2="65" stroke="#aaa"/><polyline points="${pts}" fill="none" stroke="#7c6ee6" stroke-width="2"/></svg></section>`;
    };
    let graphHTML="";
    if(audioFeatures){
      graphHTML=lineSvg(audioFeatures.waveform.map(v=>v*2-1),"Waveform — amplitude over time")+
        lineSvg(audioFeatures.energy.map(v=>Math.min(1,v*5)),"Energy variation — RMS loudness")+
        lineSvg(audioFeatures.pitch.map(v=>v?Math.min(1,Math.max(0,(v-75)/325)):0),"Pitch contour — approximate");
      graphHTML+=`<section><h3>Spectrogram — frequency intensity</h3><svg viewBox="0 0 700 180" width="100%" xmlns="http://www.w3.org/2000/svg">${audioFeatures.spectrogram.map((row,x)=>row.map((v,y)=>`<rect x="${x*700/audioFeatures.spectrogram.length}" y="${180-y*180/row.length}" width="${700/audioFeatures.spectrogram.length+1}" height="${180/row.length+1}" fill="rgb(${Math.round(30+v*210)},${Math.round(45+v*120)},${Math.round(90+v*100)})"/>`).join("")).join("")}</svg></section>`;
    }
    const html=`<!doctype html><html><head><meta charset="utf-8"><title>EmotionLens Report</title><style>body{font-family:Arial,sans-serif;max-width:900px;margin:40px auto;padding:20px;color:#24243a}h1,h2{color:#6256c8}section{margin:28px 0;padding:20px;border:1px solid #ddd;border-radius:12px}svg{background:#fafafa;border-radius:8px}li{margin:8px}</style></head><body><h1>✧ EmotionLens Analysis Report</h1><p>Generated: ${esc(new Date().toLocaleString())}</p><section><h2>Predicted Emotion</h2><h3>${esc(emotion)}</h3><h2>Model Confidence</h2><ul>${confidenceText.map(([n,v])=>`<li>${esc(n)}: ${esc(v)}%</li>`).join("")}</ul></section><section><h2>Personal Insight</h2><h3>${esc(insight.title)}</h3><p>${esc(insight.tip)}</p><h3>Suggested Activity</h3><p>${esc(insight.activity)}</p></section><h2>Audio Signal Visualizations</h2>${graphHTML||"<p>Audio graph extraction was unavailable for this recording.</p>"}<section><p><strong>Disclaimer:</strong> Emotion predictions are model estimates based on vocal patterns and should not be treated as definitive judgments about a person's feelings or as a diagnosis.</p><p>Generated by EmotionLens · Speech Emotion Recognition System</p></section></body></html>`;
    const blob=new Blob([html],{type:"text/html;charset=utf-8"});
    const url=URL.createObjectURL(blob);const link=document.createElement("a");
    link.href=url;link.download=`EmotionLens_Report_${Date.now()}.html`;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };

  // EMOTION ICON
  const getEmotionIcon = (emotion) => {
    const found = emotions.find(
      (item) =>
        item.name.toLowerCase() ===
        String(emotion).toLowerCase()
    );

    return found ? found.icon : "✨";
  };

  return (
    <div className="app">
      {/* HEADER */}
      <header className="header">
        <div className="logo">
          <span className="logo-icon">✧</span>
          EmotionLens
        </div>

        <nav className="navbar">
          <a href="#home">Home</a>
          <a href="#analyzer">Analyzer</a>
          <a href="#analytics">Analytics</a>
          <a href="#about">About</a>
          <a href="#history">History</a>
        </nav>
      </header>

      {/* HERO */}
      <main id="home">
        <section className="hero">
          <div className="hero-content">
            <span className="hero-label">
              AI SPEECH ANALYSIS
            </span>

            <p className="hero-subtitle">
              DEEP LEARNING · SPEECH EMOTION RECOGNITION
            </p>

            <h1>
              Understand the emotion
              <br />
              behind every voice.
            </h1>

            <p className="hero-description">
              Analyze speech patterns with AI to uncover the
              emotions hidden in voice. Upload an audio file
              or record directly to get started.
            </p>

            <button
              type="button"
              className="primary-button"
              onClick={scrollToAnalyzer}
            >
              Start Analysis ✦
            </button>
          </div>
        </section>

        {/* ANALYZER */}
        <section className="voice-analysis" id="analyzer">
          <div className="section-heading">
            <span className="section-label">
              ANALYZER
            </span>

            <h2>Voice Analysis</h2>

            <p>
              Choose how you'd like to provide your audio.
            </p>
          </div>

          {/* MODE SWITCH */}
          <div className="mode-switch">
            <button
              type="button"
              className={`mode-button ${
                mode === "upload" ? "active" : ""
              }`}
              onClick={() => {
                setMode("upload");
                resetAnalysis();
              }}
            >
              ↑ Upload Audio
            </button>

            <button
              type="button"
              className={`mode-button ${
                mode === "record" ? "active" : ""
              }`}
              onClick={() => {
                setMode("record");
                resetAnalysis();
              }}
            >
              ● Record Live
            </button>
          </div>

          {/* UPLOAD */}
          {mode === "upload" && (
            <div
              className={`upload-area ${
                dragging ? "dragging" : ""
              }`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
            >
              <div className="upload-icon">↑</div>

              <h3>Drop your audio file here</h3>

              <p>or browse files from your device</p>

              <input
                ref={fileInputRef}
                type="file"
                accept=".mp3,.wav,.m4a,.webm,.ogg,audio/*"
                hidden
                onChange={(event) =>
                  handleFile(event.target.files[0])
                }
              />

              <button
                type="button"
                className="secondary-button"
                onClick={() => fileInputRef.current?.click()}
              >
                Browse Files
              </button>

              <p className="file-info">
                Audio files · MP3, WAV, M4A, WebM and supported formats
              </p>
            </div>
          )}

          {/* RECORD */}
          {mode === "record" && (
            <div className="record-area">
              <div className="record-icon">
                {recording ? "🔴" : "🎙️"}
              </div>

              <h3>
                {recording
                  ? "Recording your voice..."
                  : "Record your voice"}
              </h3>

              <p>
                {recording
                  ? "Speak naturally into your microphone."
                  : "Use your microphone to capture speech."}
              </p>

              <div className="recording-timer">
                {formatTime(recordingTime)}
              </div>

              {!recording && !recordedFile && (
                <button
                  type="button"
                  className="primary-button"
                  onClick={startRecording}
                >
                  ● Start Recording
                </button>
              )}

              {recording && (
                <button
                  type="button"
                  className="remove-button"
                  onClick={stopRecording}
                >
                  ■ Stop Recording
                </button>
              )}
            </div>
          )}

          {/* AUDIO SELECTED */}
          {audioToAnalyze && (
            <div className="audio-preview">
              <div className="audio-file-info">
                <span className="audio-icon">♫</span>

                <div>
                  <h4>Audio Selected</h4>
                  <p>{audioToAnalyze.name}</p>
                </div>
              </div>

              <audio
                controls
                src={URL.createObjectURL(audioToAnalyze)}
                className="audio-player"
              />

              <button
                type="button"
                className="remove-button"
                onClick={clearAudio}
              >
                Remove Audio
              </button>
            </div>
          )}

          {/* ANALYZE */}
          <button
            type="button"
            className="analyze-button"
            disabled={!audioToAnalyze || recording || loading}
            onClick={handleAnalyze}
          >
            {loading
              ? "Analyzing Audio..."
              : "✦ Analyze Emotion"}
          </button>

          {error && (
            <div className="error-message">
              {error}
            </div>
          )}

          {/* RESULTS */}
          {result && (
            <section className="emotion-result">
              <div className="result-header">
                <span className="section-label">
                  ANALYSIS COMPLETE
                </span>

                <h2>Emotion Analysis Results</h2>
              </div>

              {/* DETAILED REPORT */}
              <div className="result-card">
                <p className="result-label">
                  DETECTED EMOTION
                </p>

                <h3 className="predicted-emotion">
                  {getEmotionIcon(result.predicted_emotion)}{" "}
                  {result.predicted_emotion}
                </h3>

                <p>
                  EmotionLens analyzed the audio and identified
                  the most likely emotion based on the extracted
                  speech features.
                </p>

                <button
                  type="button"
                  className="primary-button"
                  onClick={downloadReport}
                  style={{ marginTop: "18px" }}
                >
                  ↓ Download Analysis Report
                </button>
              </div>

              {/* CONFIDENCE */}
              {result.confidence && (
                <div className="confidence-section">
                  <h3>Emotion Confidence Dashboard</h3>

                  <p className="dashboard-caption">
                    Model scores across the available emotion categories.
                  </p>

                  <div className="confidence-list">
                    {Object.entries(result.confidence)
                      .sort(
                        (a, b) =>
                          Number(b[1]) - Number(a[1])
                      )
                      .map(([emotion, score]) => (
                        <div
                          className="confidence-item"
                          key={emotion}
                        >
                          <div className="confidence-label">
                            <span>{emotion}</span>
                            <span>{score}%</span>
                          </div>

                          <div className="confidence-bar">
                            <div
                              className="confidence-fill"
                              style={{
                                width: `${Math.max(
                                  0,
                                  Math.min(100, Number(score))
                                )}%`,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              <AudioCharts features={audioFeatures} />

              <p className="privacy-note">
                Emotion predictions are model estimates based
                on vocal patterns and should not be treated as
                definitive judgments about a person's feelings.
              </p>

              {/* INSIGHTS */}
              {(() => {
                const key = String(
                  result.predicted_emotion || "neutral"
                ).toLowerCase();

                const insight =
                  emotionTips[key] || emotionTips.neutral;

                return (
                  <div className="insights-panel">
                    <span className="section-label">
                      PERSONAL INSIGHT
                    </span>

                    <h3>{insight.title}</h3>

                    <p>{insight.tip}</p>

                    <div className="quick-activity">
                      <strong>Quick activity</strong>
                      <p>{insight.activity}</p>
                    </div>
                  </div>
                );
              })()}

              {/* JOURNAL */}
              <div className="journal-panel">
                <span className="section-label">
                  REFLECTION JOURNAL
                </span>

                <h3>How did you actually feel?</h3>

                <p>
                  The model's prediction is only an estimate.
                  Add your own reflection if you'd like.
                </p>

                <textarea
                  className="journal-input"
                  rows="4"
                  value={journalText}
                  onChange={(e) => {
                    setJournalText(e.target.value);
                    setJournalSaved(false);
                  }}
                  placeholder="Write a short reflection..."
                />

                <button
                  type="button"
                  className="primary-button"
                  onClick={saveJournal}
                  disabled={!journalText.trim()}
                >
                  Save Reflection
                </button>

                {journalSaved && (
                  <p className="saved-message">
                    Reflection saved on this device.
                  </p>
                )}

              </div>

              <button
                type="button"
                className="secondary-button"
                style={{ marginTop: "20px" }}
                onClick={clearAudio}
              >
                Analyze Another Audio
              </button>
            </section>
          )}

          <p className="privacy-note">
            Audio is processed by the EmotionLens deep learning model.
          </p>
        </section>

        {/* ANALYTICS */}
        <section
          className="emotion-categories"
          id="analytics"
        >
          <div className="section-heading">
            <span className="section-label">
              DATA ANALYTICS
            </span>

            <h2>Emotion Trend Analytics</h2>

            <p>
              An overview of the emotions detected in your saved analyses.
            </p>
          </div>

          <div className="history-panel">
            <div className="analytics-summary">
              <div className="result-card">
                <span className="result-label">
                  TOTAL ANALYSES
                </span>
                <h3>{totalAnalyses}</h3>
              </div>

              <div className="result-card">
                <span className="result-label">
                  MOST FREQUENT EMOTION
                </span>

                <h3>
                  {mostFrequentEmotion
                    ? `${getEmotionIcon(
                        mostFrequentEmotion[0]
                      )} ${mostFrequentEmotion[0]}`
                    : "No data yet"}
                </h3>

                {mostFrequentEmotion && (
                  <p>
                    Detected {mostFrequentEmotion[1]}{" "}
                    {mostFrequentEmotion[1] === 1
                      ? "time"
                      : "times"}
                  </p>
                )}
              </div>
            </div>

            <h3>Emotion Distribution</h3>

            {totalAnalyses === 0 ? (
              <p>
                Complete an analysis to start building your emotion analytics.
              </p>
            ) : (
              <div className="confidence-list">
                {Object.entries(emotionStats)
                  .sort((a, b) => b[1] - a[1])
                  .map(([emotion, count]) => {
                    const percentage = Math.round(
                      (count / totalAnalyses) * 100
                    );

                    return (
                      <div
                        className="confidence-item"
                        key={emotion}
                      >
                        <div className="confidence-label">
                          <span>
                            {getEmotionIcon(emotion)}{" "}
                            {emotion}
                          </span>

                          <span>
                            {count} · {percentage}%
                          </span>
                        </div>

                        <div className="confidence-bar">
                          <div
                            className="confidence-fill"
                            style={{
                              width: `${percentage}%`,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </section>

        {/* EMOTION CATEGORIES */}
        {/* UNIFIED RECORDS SECTION */}
        <section className="dashboard-section" id="history">
          <div className="section-heading">
            <span className="section-label">YOUR RECORDS</span>
            <h2>EmotionLens Records</h2>
            <p>Keep track of your voice analyses and personal reflections in one place.</p>
          </div>

          <div className="records-grid">
            <div className="history-panel records-card">
              <div className="history-heading">
                <div>
                  <h3>Analysis History</h3>
                  <p className="records-count">{history.length} saved {history.length === 1 ? "analysis" : "analyses"}</p>
                </div>
                <button type="button" className="secondary-button" onClick={clearHistory} disabled={!history.length}>Clear History</button>
              </div>
              {history.length === 0 ? (
                <div className="records-empty">Your previous analyses will appear here.</div>
              ) : (
                history.map((entry) => (
                  <div className="record-entry" key={entry.id}>
                    <div className="record-emotion-icon">{getEmotionIcon(entry.emotion)}</div>
                    <div className="record-entry-content">
                      <strong>{entry.emotion}</strong>
                      <span>{new Date(entry.date).toLocaleString()}</span>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="journal-panel records-card">
              <div className="history-heading">
                <div>
                  <h3>Saved Reflections</h3>
                  <p className="records-count">{journalEntries.length} saved {journalEntries.length === 1 ? "reflection" : "reflections"}</p>
                </div>
                <button type="button" className="secondary-button" onClick={clearJournal} disabled={!journalEntries.length}>Clear Reflections</button>
              </div>
              {journalEntries.length === 0 ? (
                <div className="records-empty">Your reflections will appear here after you save one.</div>
              ) : (
                journalEntries.map((entry) => (
                  <div className="reflection-record" key={entry.id}>
                    <div className="reflection-record-heading">
                      <div className="record-emotion-icon">{getEmotionIcon(entry.emotion)}</div>
                      <strong>{entry.emotion}</strong>
                      <span>{new Date(entry.date).toLocaleString()}</span>
                    </div>
                    <p className="reflection-record-text">{entry.text}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
        <section className="emotion-categories" id="about">
          <div className="section-heading">
            <span className="section-label">
              EMOTION CLASSIFICATION
            </span>

            <h2>Emotion Categories</h2>

            <p>
              Emotion classes our model aims to recognize.
            </p>
          </div>

          <div className="emotion-grid">
            {emotions.map((emotion) => (
              <div
                className="emotion-category"
                key={emotion.name}
              >
                <span className="emotion-icon">
                  {emotion.icon}
                </span>

                <h3>{emotion.name}</h3>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="footer">
        <div className="footer-logo">
          ✧ EmotionLens
        </div>

        <p>
          Speech Emotion Recognition using Deep Learning
        </p>

        <p>
          © 2026 EmotionLens · Academic Project
        </p>
      </footer>
    </div>
  );
}

export default App;
