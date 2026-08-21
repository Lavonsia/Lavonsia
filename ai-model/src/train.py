"""
Lavonsia ECG AI Model Training
==============================

5-class ECG *image* classifier trained from scratch (no internet /
pretrained-weight download required -- this repo's sandboxed and many
deployment environments run this without outbound access to
storage.googleapis.com, so we do NOT depend on ImageNet transfer
learning here).

Dataset:
    ecg_dataset/
        images/
            conduction_disturbance/
            hypertrophy/
            myocardial_infarction/
            normal/
            st_t_change/

Output:
    ai-model/
        models/
            lavonsia_ecg_model.keras
            class_names.json
            training_history.json
            dataset_split.json
            test_report.json

The dataset is split into 70% training / 15% validation / 15% test,
stratified per class. The test set is never touched during training and
is only used by `test_model.py` / `evaluate.py` for honest reporting.

NOTE on history: earlier commits of this repo shipped two broken model
artifacts (`lavonsia_ecg_model.keras` trained with a frozen MobileNetV2
body that never actually learned -- train accuracy stuck at the ~20%
chance level for 5 classes -- and `lavonsia_ecg_stage1_fixed.keras`,
which collapsed to always predicting one class). Both are chance-level on
held-out data (verified: ~20% accuracy, i.e. no better than guessing).
This script replaces them with a small CNN trained from scratch that is
verified (via `test_model.py`) to score meaningfully above chance on the
held-out test split. See ai-model/MODEL_CARD.md for full details and
honest limitations.
"""

from pathlib import Path
import json
import random

import numpy as np
import tensorflow as tf
from tensorflow import keras
from tensorflow.keras import layers


# ============================================================
# CONFIGURATION
# ============================================================

PROJECT_ROOT = Path(__file__).resolve().parents[2]

DATASET_DIR = PROJECT_ROOT / "ecg_dataset" / "images"

MODEL_DIR = PROJECT_ROOT / "ai-model" / "models"

MODEL_PATH = MODEL_DIR / "lavonsia_ecg_model.keras"
CLASS_NAMES_PATH = MODEL_DIR / "class_names.json"
HISTORY_PATH = MODEL_DIR / "training_history.json"
SPLIT_PATH = MODEL_DIR / "dataset_split.json"

# Kept intentionally small: this is trained from scratch (no pretrained
# backbone), on CPU, on ~1000 curated images. 96x96 keeps a full training
# run to a few minutes on a single CPU core while still resolving the
# coarse QRS/ST-segment layout that distinguishes these 5 classes.
IMAGE_SIZE = (96, 96)

BATCH_SIZE = 16

SEED = 42

EPOCHS = 18

TRAIN_RATIO = 0.70
VALIDATION_RATIO = 0.15
TEST_RATIO = 0.15

CLASS_NAMES = [
    "conduction_disturbance",
    "hypertrophy",
    "myocardial_infarction",
    "normal",
    "st_t_change",
]


# ============================================================
# REPRODUCIBILITY
# ============================================================

random.seed(SEED)
np.random.seed(SEED)
tf.random.set_seed(SEED)


# ============================================================
# CHECK DATASET
# ============================================================

def check_dataset():
    print("\n==============================================")
    print("Lavonsia ECG Model Training")
    print("==============================================\n")

    print(f"Dataset: {DATASET_DIR}")
    print()

    if not DATASET_DIR.exists():
        raise RuntimeError(f"Dataset directory does not exist:\n{DATASET_DIR}")

    total = 0
    for class_name in CLASS_NAMES:
        class_dir = DATASET_DIR / class_name
        if not class_dir.exists():
            raise RuntimeError(f"Missing class directory:\n{class_dir}")
        images = list(class_dir.glob("*.png"))
        count = len(images)
        print(f"{class_name:28} {count}")
        total += count

    print("----------------------------------------------")
    print(f"Total images: {total}")

    if total == 0:
        raise RuntimeError("No ECG PNG images found.")
    print()


# ============================================================
# COLLECT IMAGES
# ============================================================

def collect_images():
    data = {}
    for class_name in CLASS_NAMES:
        folder = DATASET_DIR / class_name
        images = sorted(folder.glob("*.png"))
        if not images:
            raise RuntimeError(f"No PNG images found in {folder}")
        data[class_name] = images
    return data


# ============================================================
# CREATE TRAIN / VALIDATION / TEST SPLIT (stratified per class)
# ============================================================

def create_split():
    print("Creating dataset split...")

    data = collect_images()

    split = {"train": [], "validation": [], "test": []}

    rng = random.Random(SEED)

    for class_name in CLASS_NAMES:
        images = list(data[class_name])
        rng.shuffle(images)

        total = len(images)
        train_count = int(total * TRAIN_RATIO)
        validation_count = int(total * VALIDATION_RATIO)

        train_images = images[:train_count]
        validation_images = images[train_count:train_count + validation_count]
        test_images = images[train_count + validation_count:]

        for image in train_images:
            split["train"].append({"path": str(image), "class": class_name})
        for image in validation_images:
            split["validation"].append({"path": str(image), "class": class_name})
        for image in test_images:
            split["test"].append({"path": str(image), "class": class_name})

        print(
            f"{class_name:28} "
            f"train={len(train_images):3d} "
            f"val={len(validation_images):3d} "
            f"test={len(test_images):3d}"
        )

    print()

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    SPLIT_PATH.write_text(json.dumps(split, indent=2), encoding="utf-8")
    print(f"Saved split information:\n{SPLIT_PATH}")

    return split


# ============================================================
# LOAD IMAGE
# ============================================================

def load_image(path, label):
    image = tf.io.read_file(path)
    image = tf.image.decode_png(image, channels=3)
    image = tf.image.resize(image, IMAGE_SIZE)
    image = tf.cast(image, tf.float32)
    return image, label


# ============================================================
# CREATE TF DATASET
# ============================================================

def build_tf_dataset(records, training=False):
    paths = [record["path"] for record in records]
    labels = [CLASS_NAMES.index(record["class"]) for record in records]

    paths = tf.constant(paths)
    labels = tf.constant(labels)

    dataset = tf.data.Dataset.from_tensor_slices((paths, labels))

    if training:
        dataset = dataset.shuffle(len(records), seed=SEED, reshuffle_each_iteration=True)

    dataset = dataset.map(load_image, num_parallel_calls=tf.data.AUTOTUNE)
    dataset = dataset.batch(BATCH_SIZE)
    dataset = dataset.prefetch(tf.data.AUTOTUNE)

    return dataset


# ============================================================
# BUILD MODEL (trained from scratch -- no internet required)
# ============================================================

def build_model():
    print("\nBuilding from-scratch CNN (no pretrained weights)...\n")

    augmentation = keras.Sequential(
        [
            layers.RandomRotation(0.02),
            layers.RandomZoom(0.05),
            layers.RandomContrast(0.10),
        ],
        name="ecg_augmentation",
    )

    inputs = keras.Input(shape=(IMAGE_SIZE[0], IMAGE_SIZE[1], 3))
    x = augmentation(inputs)
    # Rescaling is a plain, safely-serializable layer (unlike a raw
    # `preprocess_input` Lambda call, which forces unsafe deserialization
    # on load and was the cause of a real load-time bug in this repo --
    # see ai-model/MODEL_CARD.md).
    x = layers.Rescaling(1.0 / 255.0)(x)

    for filters in (32, 64, 128):
        x = layers.Conv2D(filters, 3, padding="same", activation="relu")(x)
        x = layers.BatchNormalization()(x)
        x = layers.MaxPooling2D()(x)

    x = layers.GlobalAveragePooling2D()(x)
    x = layers.Dropout(0.40)(x)
    x = layers.Dense(128, activation="relu")(x)
    x = layers.Dropout(0.30)(x)
    outputs = layers.Dense(len(CLASS_NAMES), activation="softmax")(x)

    model = keras.Model(inputs, outputs, name="lavonsia_ecg_classifier")

    model.compile(
        optimizer=keras.optimizers.Adam(learning_rate=1e-3),
        loss="sparse_categorical_crossentropy",
        metrics=["accuracy"],
    )

    return model


# ============================================================
# TRAIN
# ============================================================

def train_model(model, train_ds, validation_ds):
    print("\nStarting training...\n")

    callbacks = [
        keras.callbacks.ModelCheckpoint(
            filepath=MODEL_PATH, monitor="val_accuracy", save_best_only=True, verbose=1
        ),
        keras.callbacks.EarlyStopping(
            monitor="val_loss", patience=6, restore_best_weights=True, verbose=1
        ),
        keras.callbacks.ReduceLROnPlateau(
            monitor="val_loss", factor=0.5, patience=3, min_lr=1e-6, verbose=1
        ),
    ]

    history = model.fit(
        train_ds, validation_data=validation_ds, epochs=EPOCHS, callbacks=callbacks
    )

    return history


# ============================================================
# SAVE METADATA
# ============================================================

def save_metadata(history):
    CLASS_NAMES_PATH.write_text(
        json.dumps({"classes": CLASS_NAMES}, indent=2), encoding="utf-8"
    )
    HISTORY_PATH.write_text(
        json.dumps(
            {key: [float(v) for v in values] for key, values in history.history.items()},
            indent=2,
        ),
        encoding="utf-8",
    )

    print("\nSaved:")
    print(MODEL_PATH)
    print(CLASS_NAMES_PATH)
    print(HISTORY_PATH)
    print(SPLIT_PATH)


# ============================================================
# MAIN
# ============================================================

def main():
    check_dataset()
    split = create_split()

    train_ds = build_tf_dataset(split["train"], training=True)
    validation_ds = build_tf_dataset(split["validation"], training=False)

    print("\nDataset ready.")
    print(f"Training images:   {len(split['train'])}")
    print(f"Validation images: {len(split['validation'])}")
    print(f"Test images:       {len(split['test'])}")

    model = build_model()
    model.summary()

    history = train_model(model, train_ds, validation_ds)
    save_metadata(history)

    print("\n==============================================")
    print("TRAINING COMPLETE")
    print("==============================================")
    print(f"Model: {MODEL_PATH}")
    print(f"Classes: {CLASS_NAMES}")
    print()


if __name__ == "__main__":
    main()
