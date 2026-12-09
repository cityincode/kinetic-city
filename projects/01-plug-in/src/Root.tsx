import React from "react";
import { CalculateMetadataFunction, Composition } from "remotion";
import sequence from "../data/sequence.json";
import { TitleSequence } from "./TitleSequence";
import { sequenceDuration, type SequenceData, type TitleSequenceProps } from "./types";

const data = sequence as SequenceData;

/**
 * Duration, fps and size are NOT hard-coded: they are derived from the props, i.e.
 * from data/sequence.json (or from --props overrides on the CLI / edits in Studio).
 */
const fromJson: CalculateMetadataFunction<TitleSequenceProps> = ({ props }) => {
  const L = props.data.layouts[props.layout];
  return {
    durationInFrames: sequenceDuration(props.data),
    fps: props.data.fps,
    width: L.width,
    height: L.height,
  };
};

export const RemotionRoot: React.FC = () => (
  <>
    {/* 16:9 master — 1920x1080 @ 30 fps */}
    <Composition
      id="PlugIn"
      component={TitleSequence}
      defaultProps={{ data, layout: "landscape" }}
      calculateMetadata={fromJson}
      durationInFrames={1}
      fps={30}
      width={1920}
      height={1080}
    />
    {/* 4:5 social cut — same components, different layout block in the JSON */}
    <Composition
      id="PlugInSquare"
      component={TitleSequence}
      defaultProps={{ data, layout: "portrait" }}
      calculateMetadata={fromJson}
      durationInFrames={1}
      fps={30}
      width={1080}
      height={1350}
    />
  </>
);
