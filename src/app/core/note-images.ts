/** Wire format accepted by the local note API. */
export interface NoteImageUpload {
  name: string;
  mime_type: string;
  data_base64: string;
}

export interface CardImage {
  id: string;
  name: string;
  url: string;
  mime_type: string;
  size: number;
}
