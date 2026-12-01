import os
import librosa
import numpy as np
import pandas as pd

DATASET_PATH = "backend/dataset/RAVDESS"

features = []
labels = []

emotion_map = {
    "01": "neutral",
    "02": "calm",
    "03": "happy",
    "04": "sad",
    "05": "angry",
    "06": "fearful",
    "07": "disgust",
    "08": "surprised"
}

print("Starting EmotionLens feature extraction...")

for actor in os.listdir(DATASET_PATH):

    actor_path = os.path.join(DATASET_PATH, actor)

    if not os.path.isdir(actor_path):
        continue

    for file in os.listdir(actor_path):

        if file.endswith(".wav"):

            file_path = os.path.join(actor_path, file)

            try:
                audio, sr = librosa.load(file_path, sr=22050)

                mfcc = librosa.feature.mfcc(
                    y=audio,
                    sr=sr,
                    n_mfcc=40
                )

                mfcc_mean = np.mean(mfcc, axis=1)

                emotion_code = file.split("-")[2]
                emotion = emotion_map.get(emotion_code)

                features.append(mfcc_mean)
                labels.append(emotion)

            except Exception as e:
                print("Error:", file, e)

print("\nExtraction complete!")

df = pd.DataFrame(features)
df["emotion"] = labels

os.makedirs("backend", exist_ok=True)

df.to_csv("backend/features.csv", index=False)

print("Total audio samples:", len(df))
print("Saved to backend/features.csv")