
from flask import Flask, request, jsonify
from flask_cors import CORS
import librosa
import numpy as np
import joblib
import os
import tempfile
import traceback

from dotenv import load_dotenv
from google import genai

# Paths
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# Load environment variables
load_dotenv(os.path.join(BASE_DIR, ".env"))

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
client = genai.Client(api_key=GEMINI_API_KEY) if GEMINI_API_KEY else None

app = Flask(__name__)
CORS(app)

# Load trained EmotionLens model
model = joblib.load(os.path.join(BASE_DIR, "emotion_model.pkl"))


@app.route("/")
def home():
    return jsonify({"message": "EmotionLens AI Backend is running!"})


@app.route("/predict", methods=["POST"])
def predict():

    if "audio" not in request.files:
        return jsonify({"error": "No audio file provided"}), 400

    audio_file = request.files["audio"]
    temp_path = None

    try:
        suffix = os.path.splitext(audio_file.filename)[1] or ".wav"

        with tempfile.NamedTemporaryFile(
            delete=False, suffix=suffix
        ) as temp:
            audio_file.save(temp)
            temp_path = temp.name

        print("\nAudio received:", audio_file.filename)
        print("Temporary file:", temp_path)

        # Decode audio
        audio, sr = librosa.load(temp_path, sr=22050)

        print("Audio decoded successfully!")
        print("Sample rate:", sr)
        print("Audio length:", len(audio))

        # Extract MFCC features
        mfcc = librosa.feature.mfcc(
            y=audio,
            sr=sr,
            n_mfcc=40
        )

        mfcc_mean = np.mean(mfcc, axis=1)

        # Model prediction
        prediction = model.predict([mfcc_mean])[0]
        probabilities = model.predict_proba([mfcc_mean])[0]

        classes = model.classes_

        confidence = {
            str(emotion): round(float(prob) * 100, 2)
            for emotion, prob in zip(classes, probabilities)
        }

        confidence = dict(
            sorted(
                confidence.items(),
                key=lambda item: item[1],
                reverse=True
            )
        )

        print("Prediction:", prediction)
        print("Scores:", confidence)

        return jsonify({
            "predicted_emotion": str(prediction),
            "confidence": confidence
        })

    except Exception as e:
        print("\n--- EMOTIONLENS ERROR ---")
        traceback.print_exc()

        return jsonify({
            "error": str(e)
        }), 500

    finally:
        if temp_path and os.path.exists(temp_path):
            os.remove(temp_path)

# AI COMPANION REMOVED

if __name__ == "__main__":
    app.run(debug=True, port=5000)