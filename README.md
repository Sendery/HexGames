# Hex Map Creator

Hex Map Creator is a dynamic web application designed for world-builders, game masters, and creators. It allows you to transform any image into an interactive, hexagonal tile map. You can upload your own artwork, generate a unique map using AI, annotate key locations, and export your work for use in other projects.

This project is built with React, TypeScript, and the Canvas API for high-performance rendering. It is designed to be lightweight, dependency-free (via ESM), and easily portable to mobile platforms like Expo Go.

## Technology Stack

- **Frontend**: React 19, TypeScript
- **Styling**: Tailwind CSS
- **Rendering**: HTML5 Canvas API for high-performance 2D drawing
- **AI Service**: Google Gemini API (`imagen-3.0-generate-002`)
- **Module Loading**: ES Modules via `esm.sh` (no local `node_modules` required)

## Key Features

- **AI-Powered Map Generation**:
  - Leverage the power of Google's Gemini API to generate rich, detailed maps from a simple text prompt.
- **Flexible Image Sources**:
  - **Upload Image**: Upload your own map image (`.png`, `.jpg`, etc.) from your device.
  - **Default Map**: Comes pre-loaded with a high-quality fantasy map for immediate use and testing.
  - **Load from JSON**: Rehydrate a complete map project from a previously exported `.json` file.
- **Interactive Map Configuration**:
  - Before generation, use a slider to interactively adjust the hexagon tile size and see a live preview of how your image will be gridded, giving you full control over the map's scale.
- **Advanced Map Exploration**:
  - **Zoom & Pan**: Seamlessly zoom with the mouse wheel and pan across the map by holding `Shift` + Dragging. The cursor changes to indicate panning mode.
  - **Overlay Controls**: Intuitive on-canvas buttons for zoom-in, zoom-out, and resetting the view to fit the map perfectly in the viewport.
- **Dynamic Tile Interaction**:
  - **3D Hover Effect**: As you mouse over a tile, it elevates in 3D with a dynamic shadow and magnifies the image content within it for a detailed view.
  - **Adjustable Hover Zoom**: Use a slider to control the intensity of the hover magnification, from a subtle 1.1x to a powerful 6.0x.
- **Rich Annotation System**:
  - **Multi-Annotation per Tile**: Add multiple, distinct annotations to a single hexagon, each with its own category and notes.
  - **Categorization**: Assign one of six categories (Interest, Resource, Enemy, Terrain, Objective, Danger) to each annotation, with unique icons and colors for at-a-glance recognition.
  - **Full CRUD in Modal**: A clean, focused modal allows you to Add, View, Edit, and Delete all annotations for any given tile.
  - **Live Annotation Counter**: A persistent side panel shows a live count of all annotations, sorted by category.
- **Versatile Data Export**:
  - **Rehydratable JSON**: Download a single `.json` file containing the entire map state (the image as a Base64 string, hex grid data, all annotations, and map configuration). This file can be re-uploaded to continue your work later.
  - **High-Resolution PNG**: Export the current state of your map as a high-resolution PNG image, including all annotation icons, perfect for sharing or use in other applications.

## Getting Started (Local Web Development)

This project uses modern ESM imports directly in the browser, so it does not require `npm install` to run.

1.  **Clone the Repository**:
    ```bash
    git clone <repository_url>
    cd <repository_name>
    ```

2.  **Set Up Environment Variables**:
    To use the AI image generation feature, you need a Google Gemini API key. Create a file named `.env` in the project root and add your key:
    ```
    API_KEY=your_google_gemini_api_key_here
    ```
    *Note: A local web server cannot access `.env` files. In a real deployment (e.g., with Vite or Create React App), this would be handled by the build tool. For simple local testing, you might need to temporarily hardcode the key in `geminiService.ts` or run a more advanced dev server.*

3.  **Run a Local Server**:
    Since the app uses ES modules, you need to serve the files over HTTP. The simplest way is with Python or a VS Code extension.

    *Using Python*:
    ```bash
    python -m http.server
    ```
    Now, open your browser to `http://localhost:8000`.

    *Using VS Code*:
    Install the **Live Server** extension, right-click `index.html`, and choose "Open with Live Server".

## How to Use the Application

1.  **Start a Project**: The app loads with a default map and a preview of the hexagonal grid.
2.  **Configure the Grid**: Use the "Hexagon Size" slider below the preview to find the perfect tile size for your map. The preview updates in real-time.
3.  **Generate the Map**: Click the "Build Hex Map" button. You will be taken to the main editor.
4.  **Explore**:
    - **Hover** over tiles to see the 3D zoom effect.
    - Use the **mouse wheel** to zoom in and out of the entire map.
    - Hold **Shift and drag** with the mouse to pan the view.
5.  **Annotate**:
    - **Click** on any hexagon to open the Annotation Modal for that tile.
    - Click **"Add Annotation"**, choose a category, add notes, and save.
    - You can add multiple annotations to the same tile (up to one of each category).
    - **Edit** or **Delete** existing annotations from the list view in the modal.
6.  **Adjust Controls**: Use the "Hover Zoom" slider in the left-hand panel to change the magnification intensity.
7.  **Export**: When you're done, click the "Export Map" button. This takes you to a new view where you can:
    - Download the complete project as a **`.json`** file.
    - Export the final map view as a **`.png`** image.

## Project Structure

The project is organized to separate concerns, making it clean, maintainable, and ready for future expansion.

```
/
├── public/
│   ├── map.png           # Default map image loaded on startup
│   └── favicon.svg       # Application icon
├── src/
│   ├── components/
│   │   ├── ImageSetup.tsx    # View for creating a map (AI gen, upload, JSON load) and configuring the hex grid with a live preview.
│   │   ├── MapEditor.tsx     # Core interactive map editor view. Manages canvas drawing, zoom/pan state, and user interactions.
│   │   ├── ExportView.tsx    # Final view for downloading the map as JSON or PNG.
│   │   └── icons/index.tsx   # A library of reusable SVG icon components for a consistent UI.
│   ├── services/
│   │   ├── geminiService.ts  # Handles all communication with the Google Gemini API for image generation.
│   │   └── mapService.ts     # The application's engine. Contains all core logic for hexagonal grid math, high-performance canvas drawing, hover/annotation effects, hit detection, and export-to-file logic.
│   ├── App.tsx             # The root React component. Manages the overall application state (current view, map data) and orchestrates the flow between the Setup, Editor, and Export views.
│   ├── constants.ts        # Stores global, static configuration data like default values, the default map URL, and styles for annotation categories.
│   ├── index.tsx           # The entry point for the React application, responsible for mounting the App component to the DOM.
│   └── types.ts            # Defines all shared TypeScript interfaces (MapData, Hex, Annotation) and enums (View, AnnotationCategory) to ensure type safety across the project.
├── index.html              # The main HTML file. Includes the Tailwind CSS CDN and sets up the import map for browser-native ESM module loading.
├── metadata.json           # Application metadata for hosting platforms.
└── README.md               # This file.
```

## Sequence Diagrams

These diagrams illustrate the primary user flows within the application.

### 1. Map Creation Flow

```mermaid
sequenceDiagram
    participant User
    participant ImageSetup
    participant App
    participant mapService

    User->>ImageSetup: Interacts with UI (uploads image, changes hex size slider)
    ImageSetup->>mapService: calls drawHexGridPreview()
    mapService-->>ImageSetup: Renders image with hex grid overlay on canvas
    User->>ImageSetup: Clicks "Build Hex Map"
    ImageSetup->>App: Calls onMapCreate(image, hexSize)
    App->>mapService: Calls generateHexGrid(width, height, hexSize)
    mapService-->>App: Returns array of Hex objects
    App->>App: Creates MapData object and sets state
    App->>App: Switches view to 'Editor'
    App-->>User: Renders the <MapEditor> component
```

### 2. Annotation Flow

```mermaid
sequenceDiagram
    participant User
    participant MapEditor
    participant AnnotationModal
    participant mapService

    User->>MapEditor: Clicks on a hexagon on the canvas
    MapEditor->>mapService: findHexAt(mouseCoords)
    mapService-->>MapEditor: Returns the clicked Hex object
    MapEditor->>MapEditor: Sets 'activeHex' state, triggering modal
    MapEditor-->>AnnotationModal: Renders with annotations for activeHex
    User->>AnnotationModal: Fills form and clicks "Save"
    AnnotationModal->>MapEditor: Calls onSave(annotationData)
    MapEditor->>MapEditor: Updates 'mapData' state with new annotation
    MapEditor-->>User: Re-renders canvas with new annotation icon
```

### 3. Export Flow

```mermaid
sequenceDiagram
    participant User
    participant MapEditor
    participant ExportView
    participant mapService

    User->>MapEditor: Clicks "Export Map" button
    MapEditor->>App: Calls onExport() to switch view
    App-->>ExportView: Renders the Export View
    User->>ExportView: Clicks "Download .png"
    ExportView->>mapService: Calls downloadPng(mapData)
    mapService->>mapService: Creates offscreen canvas, draws full map, generates data URL
    mapService-->>User: Triggers browser file download
```

## Expo Go Integration Guide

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

## License

This project is licensed under the MIT License. See the LICENSE file for details.
