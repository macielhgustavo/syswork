import {createDocumentCrypto} from "../../../packages/security/document-crypto";
import {Fault} from "./security";
export function documentCrypto(){
  try{return createDocumentCrypto()}catch{throw new Fault(503,"DOCUMENT_CRYPTO","Proteção de documentos temporariamente indisponível.")}
}
