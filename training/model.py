import keras
from keras import layers

# 1. Define the Input Layer (224x224 RGB Images)
inputs = layers.Input(shape=(224, 224, 3), name="input_layer_1")

# 2. Sequential Data Augmentation Pipeline
# Inside your config: factor=[-0.05, 0.05], height/width factor=0.1, translation=0.05
data_augmentation = keras.Sequential([
    layers.RandomRotation(factor=(-0.05, 0.05), fill_mode="reflect"),
    layers.RandomZoom(height_factor=0.1, width_factor=None, fill_mode="reflect"),
    layers.RandomTranslation(height_factor=0.05, width_factor=0.05, fill_mode="reflect")
], name="data_augmentation")

x = data_augmentation(inputs)

# 3. EfficientNetB0 Backbone Feature Extractor
# Your config indicates most internal blocks are frozen (trainable: false)
base_model = keras.applications.EfficientNetB0(
    include_top=False, 
    weights="imagenet", # or None if you are randomly initializing
    input_shape=(224, 224, 3)
)
base_model.trainable = False  # Matches the 'trainable: false' attributes in your json

# Optional: selectively unfreeze late blocks if customizing (like block6a onward in your JSON)
# for layer in base_model.layers:
#     if "block6" in layer.name or "block7" in layer.name or "top" in layer.name:
#         layer.trainable = True

x = base_model(x, training=False)

# 4. Final Classification Head
x = layers.GlobalAveragePooling2D(name="global_average_pooling2d")(x)
x = layers.Dropout(rate=0.3, name="dropout")(x)
outputs = layers.Dense(units=28, activation="softmax", name="dense")(x) # 28 output classes

# 5. Construct the Full Functional Model
model = keras.Model(inputs=inputs, outputs=outputs, name="functional_1")

# 6. Compile config parsed from the JSON
model.compile(
    optimizer=keras.optimizers.Adam(learning_rate=9.999999747378752e-06),
    loss="sparse_categorical_crossentropy",
    metrics=["accuracy"]
)

model.summary()
