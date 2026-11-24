import EmojiPicker from './LazyEmojiPicker';

export default function CalloutIconPicker(props: any) {
  return <EmojiPicker {...props} ariaLabel="Choose a callout icon" storagePrefix="mila:callout-emoji" />;
}
