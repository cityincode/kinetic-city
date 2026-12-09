import React from "react";
import { CalculateMetadataFunction, Composition } from "remotion";
import sequence from "../data/sequence.json";
import register from "../data/register.json";
import hkRecords from "../data/hk-records.json";
import { TitleSequence } from "./TitleSequence";
import { RegisterSequence } from "./RegisterSequence";
import {
  registerDuration,
  sequenceDuration,
  type HkDataset,
  type RegisterData,
  type RegisterProps,
  type SequenceData,
  type TitleSequenceProps,
} from "./types";

const data = sequence as SequenceData;
const registerData = register as RegisterData;
/** The processed dataset written by scripts/fetch-data.mjs (rendering never hits the network for data). */
const records = hkRecords as HkDataset;

/**
 * Duration, fps and size are NOT hard-coded: they are derived from the props, i.e.
 * from the JSON (or from --props overrides on the CLI / edits in Studio).
 */
const fromJson: CalculateMetadataFunction<TitleSequenceProps> = ({ props }) => {
  const L = props.data.layouts[props.layout];
  return { durationInFrames: sequenceDuration(props.data), fps: props.data.fps, width: L.width, height: L.height };
};
const fromRegisterJson: CalculateMetadataFunction<RegisterProps> = ({ props }) => {
  const L = props.data.layouts[props.layout];
  return { durationInFrames: registerDuration(props.data), fps: props.data.fps, width: L.width, height: L.height };
};

export const RemotionRoot: React.FC = () => (
  <>
    {/* MAIN — collage grid fed by the planning-application records, 1920x1080 @ 30 fps */}
    <Composition
      id="PlugIn"
      component={TitleSequence}
      defaultProps={{ data, records, layout: "landscape" }}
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
      defaultProps={{ data, records, layout: "portrait" }}
      calculateMetadata={fromJson}
      durationInFrames={1}
      fps={30}
      width={1080}
      height={1350}
    />
    {/* Alternate cut — the self-printing register (data/register.json) */}
    <Composition
      id="PlugInRegister"
      component={RegisterSequence}
      defaultProps={{ data: registerData, records, layout: "landscape" }}
      calculateMetadata={fromRegisterJson}
      durationInFrames={1}
      fps={30}
      width={1920}
      height={1080}
    />
    <Composition
      id="PlugInRegisterSquare"
      component={RegisterSequence}
      defaultProps={{ data: registerData, records, layout: "portrait" }}
      calculateMetadata={fromRegisterJson}
      durationInFrames={1}
      fps={30}
      width={1080}
      height={1350}
    />
  </>
);
