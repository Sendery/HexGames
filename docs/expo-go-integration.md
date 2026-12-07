# Expo Go Integration Guide


This application was designed to be portable. Here’s a detailed guide on how to integrate the core logic into an Expo Go project.

### 1. Component & API Mapping

| Web Feature                | Web Implementation      | Expo Go Equivalent(s)                                   |
| -------------------------- | ----------------------- | ------------------------------------------------------- |
| Rendering                  | HTML5 Canvas API        | `react-native-svg`                                      |
| Image Upload               | `<input type="file">`   | `expo-image-picker`                                     |
| File Export                | `<a>` tag download      | `expo-file-system` + `expo-sharing`                     |
| Component-to-Image         | `canvas.toDataURL()`    | `react-native-view-shot`                                |
| User Gestures (Pan/Zoom)   | DOM Mouse Events        | `react-native-gesture-handler` (PanGestureHandler, etc.)|
| Styling                    | Tailwind CSS            | StyleSheet API or framework like NativeWind             |

### 2. Step-by-Step Migration Strategy

1.  **Setup Expo Project**:
    ```bash
    npx create-expo-app MobileHexMap --template blank-ts
    cd MobileHexMap
    ```

2.  **Install Dependencies**:
    ```bash
    npx expo install react-native-svg expo-image-picker expo-file-system expo-sharing react-native-view-shot react-native-gesture-handler
    ```

3.  **Migrate Source Code**: Copy the `src/components`, `src/services`, `src/types.ts`, and `src/constants.ts` from the web project into your Expo project. Adjust import paths as needed.

4.  **Adapt Services (`mapService.ts`)**:
    The drawing functions must be rewritten to return JSX instead of drawing to a canvas. `generateHexGrid` can be reused as-is.

    *Example: Creating a single SVG Hex Tile component*:
    ```tsx
    // New file: components/HexTile.tsx
    import React from 'react';
    import { G, Polygon, ClipPath, Image as SvgImage } from 'react-native-svg';
    import { Hex } from '../types';

    interface HexTileProps {
      hex: Hex;
      imageUri: string;
      // ... other props
    }

    const HexTile: React.FC<HexTileProps> = ({ hex, imageUri }) => {
      const points = hex.vertices.map(p => `${p.x},${p.y}`).join(' ');
      const clipId = `clip-${hex.id.replace(',', '-')}`;

      return (
        <G x={hex.center.x} y={hex.center.y}>
            <ClipPath id={clipId}>
                <Polygon points={points} transform={`translate(${-hex.center.x}, ${-hex.center.y})`} />
            </ClipPath>
            <SvgImage
                href={{ uri: imageUri }}
                x={0}
                y={0}
                width={...} // imageWidth
                height={...} // imageHeight
                preserveAspectRatio="xMidYMid slice"
                clipPath={`url(#${clipId})`}
                transform={`translate(${-hex.center.x}, ${-hex.center.y})`}
            />
            <Polygon
                points={points}
                fill="none"
                stroke="rgba(255, 255, 255, 0.2)"
                strokeWidth="1"
                transform={`translate(${-hex.center.x}, ${-hex.center.y})`}
            />
        </G>
      );
    };
    ```

5.  **Adapt Components (`MapEditor.tsx`)**:
    - Replace `<canvas>` with `<Svg>` from `react-native-svg`.
    - Inside the `<Svg>`, map over `mapData.hexes` and render your new `<HexTile>` component for each.
    - Wrap the `<Svg>` with gesture handlers from `react-native-gesture-handler` to manage pan and zoom state, which would then be applied to the `<Svg>`'s `viewBox` prop.

6.  **Adapt Image Upload (`ImageSetup.tsx`)**:
    - Replace the upload button's logic with `expo-image-picker`.
    ```tsx
    import * as ImagePicker from 'expo-image-picker';

    const handleImageUpload = async () => {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        alert('Permission to access photos is required!');
        return;
      }

      let result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 1,
      });

      if (!result.canceled) {
        const imageSrc = result.assets[0].uri;
        // Now use this URI for the map creation process
      }
    };
    ```

7.  **Adapt Exporting (`ExportView.tsx`)**:
    - Wrap your `<Svg>` map view in `<ViewShot>`.
    - Use `expo-file-system` to save the captured image URI or JSON string to a local file.
    - Use `expo-sharing` to open the native share dialog with the local file URI.

### 3. Challenges & Considerations

-   **Performance**: Rendering thousands of `<Svg>` nodes can be slow on mobile. Consider virtualization techniques (rendering only the visible hexes) for very large maps.
-   **Gesture Complexity**: Replicating the smooth, browser-based pan and zoom with `react-native-gesture-handler` requires careful state management.
-   **API Keys**: Never hardcode API keys. Use a library like `react-native-dotenv` to manage environment variables securely in your mobile build process.
