import os
import librosa
import numpy as np
import joblib

# Load trained model
model = joblib.load("backend/emotion_model.pkl")

# Dataset path
dataset_path = "backend/dataset/RAVDESS"

# Find an audio file automatically
audio_path = None

for root, dirs, files in os.walk(dataset_path):
    for file in files:
        if file.endswith(".wav"):
            audio_path = os.path.join(root, file)
            break
    if audio_path:
        break

if audio_path is None:
    print("No audio file found!")
    exit()

print("=" * 40)
print("EmotionLens AI Model Test")
print("=" * 40)

print("\nAudio file:", audio_path)

# Load audio
audio, sr = librosa.load(audio_path, sr=22050)

# Extract MFCC features
mfcc = librosa.feature.mfcc(
    y=audio,
    sr=sr,
    n_mfcc=40
)

mfcc_mean = np.mean(mfcc, axis=1)

# Predict emotion
prediction = model.predict([mfcc_mean])[0]

# Get confidence scores
probabilities = model.predict_proba([mfcc_mean])[0]

print("\nPredicted Emotion:", prediction)

print("\nEmotion Confidence Scores:")
print("-" * 30)

for emotion, probability in zip(model.classes_, probabilities):
    print(f"{emotion.capitalize():10s}: {probability * 100:.2f}%")

print("\nTesting Complete!")
print("=" * 40)